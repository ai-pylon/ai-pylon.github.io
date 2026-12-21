import ctypes
import threading
import unittest
from unittest.mock import MagicMock, patch
from daemons.windows.caps import desktop_wakeup as module


class WakeupTests(unittest.TestCase):
    _native_probe = staticmethod(module._interactive_session)
    def setUp(self):
        session = patch.object(module, '_interactive_session', return_value=(True, None))
        session.start()
        self.addCleanup(session.stop)

    def make(self):
        with patch.object(module, '_detect_modern_standby', return_value=False):
            worker = module._Wakeup()
        worker._keep_awake_tick = MagicMock()
        worker._jiggle_tick = MagicMock()
        worker.restore_display_policy = MagicMock()
        return worker

    def test_expiry_clears_on_owner_thread(self):
        worker = self.make()
        worker._deadline = 100
        power = MagicMock()
        callers = []
        power.side_effect = lambda flags: callers.append(threading.get_ident()) or 1
        with patch.object(module.time, 'monotonic', return_value=101), patch.object(ctypes, 'windll') as api:
            api.kernel32.SetThreadExecutionState = power
            worker._step()
        self.assertFalse(worker.active)
        self.assertTrue(worker._expired)
        self.assertEqual(callers, [threading.get_ident()])
        worker.restore_display_policy.assert_called_once()
        worker._keep_awake_tick.assert_not_called()
        worker._jiggle_tick.assert_not_called()

    def test_resume_one_hour_and_unlimited(self):
        worker = self.make()
        worker.start = MagicMock()
        with patch.object(module.time, 'monotonic', return_value=100):
            worker.set_active(True, 3600)
            self.assertEqual(worker._deadline, 3700)
            worker.set_active(False)
            self.assertIsNone(worker._deadline)
            worker.set_active(True, 0)
            self.assertIsNone(worker._deadline)
            self.assertTrue(worker.active)

    def expired_worker(self):
        worker=self.make();worker.active=False;worker._expired=True;worker._deadline=None;worker._expiry_input_tick=1000
        return worker

    def test_new_input_restarts_expired_timer(self):
        worker=self.expired_worker();worker._input_tick=MagicMock(return_value=2000)
        with patch.object(module.time,'monotonic',return_value=500),patch.object(ctypes,'windll'):
            worker._step()
        self.assertTrue(worker.active);self.assertFalse(worker._expired)
        self.assertEqual(worker._deadline,4100);self.assertEqual(worker._auto_resume_count,1)
        worker._keep_awake_tick.assert_called_once();worker._jiggle_tick.assert_called_once()

    def test_no_input_or_own_synthetic_input_keeps_expired(self):
        for tick in (1000,1500):
            worker=self.expired_worker();worker._synthetic_tick=1500;worker._input_tick=MagicMock(return_value=tick)
            with patch.object(ctypes,'windll'):worker._step()
            self.assertFalse(worker.active);self.assertTrue(worker._expired)
            worker._keep_awake_tick.assert_not_called()

    def test_return_must_be_signed_in_and_interactive(self):
        worker=self.expired_worker();worker._input_tick=MagicMock(return_value=2000)
        with patch.object(ctypes,'windll'),patch.object(module,'_interactive_session',return_value=(False,'locked_or_secure_desktop')):
            worker._step()
        self.assertFalse(worker.active)
        with patch.object(ctypes,'windll'),patch.object(module,'_interactive_session',return_value=(True,None)):
            worker._step()
        self.assertTrue(worker.active)

    def test_explicit_pause_does_not_auto_restart(self):
        worker=self.expired_worker();worker.start=MagicMock();worker.set_active(False)
        worker._input_tick=MagicMock(return_value=2000)
        with patch.object(ctypes,'windll'):worker._step()
        self.assertFalse(worker.active);self.assertFalse(worker._expired)
        worker._keep_awake_tick.assert_not_called()

    def test_synthetic_input_does_not_reset_physical_idle(self):
        worker = self.make()
        worker._physical_tick = 1000
        worker._synthetic_tick = 9000
        worker._input_tick = MagicMock(return_value=9000)
        with patch.object(ctypes, 'windll') as api:
            api.kernel32.GetTickCount.return_value = 10000
            self.assertEqual(worker._user_idle_seconds(), 9)
            worker._input_tick.return_value = 9500
            self.assertEqual(worker._user_idle_seconds(), .5)

    def test_background_start_does_not_need_page(self):
        worker = self.make()
        worker.start = MagicMock()
        with patch.object(module, '_W', worker):
            module.start_background()
        worker.start.assert_called_once()

    def test_status_logs_periodically_and_on_transition(self):
        worker = self.make()
        worker.snapshot = MagicMock(return_value={'active': True})
        with patch.object(module.time, 'monotonic', return_value=100), patch.object(module._LOG, 'info') as emit:
            worker._log_status()
            worker._log_status()
            self.assertEqual(emit.call_count, 1)
            worker.active = False
            worker._log_status()
            self.assertEqual(emit.call_count, 2)
        with patch.object(module.time, 'monotonic', return_value=161), patch.object(module._LOG, 'info') as emit:
            worker._log_status()
            emit.assert_called_once()

    def activity_worker(self):
        worker = self.make()
        worker._jiggle_tick = module._Wakeup._jiggle_tick.__get__(worker)
        worker._user_idle_seconds = MagicMock(return_value=0)
        return worker

    def test_native_activity_abi_and_pair(self):
        def send(count, events, size):
            self.assertEqual(count, 2)
            self.assertEqual(size, 40 if ctypes.sizeof(ctypes.c_void_p) == 8 else 28)
            self.assertEqual([e.payload.mouse.dx for e in events], [1, -1])
            self.assertEqual([e.payload.mouse.flags for e in events], [1, 1])
            return 2
        with patch.object(ctypes, 'windll') as api:
            api.user32.SendInput.side_effect = send
            self.assertEqual(module._send_activity(), 2)
            api.user32.SendInput.side_effect = None
            api.user32.SendInput.return_value = 0
            with self.assertRaises(OSError):
                module._send_activity()

    def test_activity_requires_idle_reset_and_retries_failure(self):
        worker = self.activity_worker()
        worker._input_tick = MagicMock(return_value=1000)
        with patch.object(module, '_send_activity', return_value=2), patch.object(module.time, 'sleep'), patch.object(module.time, 'monotonic', return_value=100):
            worker._jiggle_tick()
            self.assertFalse(worker._last_input_verified)
            self.assertEqual(worker._stats['jiggle_calls'], 0)
            self.assertEqual(worker._stats['activity_failures'], 1)
        worker._input_tick.side_effect = [1000, 2000]
        with patch.object(module, '_send_activity', return_value=2), patch.object(module.time, 'sleep'), patch.object(module.time, 'monotonic', return_value=105), patch.object(ctypes, 'windll') as api:
            api.kernel32.GetTickCount.return_value = 2000
            worker._jiggle_tick()
        self.assertTrue(worker._last_input_verified)
        self.assertIsNone(worker._input_last_error)
        self.assertEqual(worker._stats['jiggle_calls'], 1)
        self.assertEqual(worker._synthetic_tick, 2000)

    def test_paused_or_backoff_does_not_inject(self):
        worker = self.activity_worker()
        with patch.object(module, '_send_activity') as send:
            worker.active = False
            worker._jiggle_tick()
            worker.active = True
            worker._deep_idle = True
            worker._jiggle_tick()
            send.assert_not_called()

    def test_locked_disconnected_or_unknown_session_releases_protection(self):
        for reason in ['locked_or_secure_desktop', 'session_disconnected', 'no_signed_in_user', 'session_query_failed']:
            worker = self.make()
            with patch.object(module, '_interactive_session', return_value=(False, reason)), patch.object(ctypes, 'windll') as api:
                worker._step()
                api.kernel32.SetThreadExecutionState.assert_called_once()
                self.assertEqual(api.kernel32.SetThreadExecutionState.call_args.args[0].value, module.ES_CONTINUOUS)
            worker._keep_awake_tick.assert_not_called()
            worker._jiggle_tick.assert_not_called()
            worker.restore_display_policy.assert_called_once()
            self.assertTrue(worker.active)  # Requested timer remains; effective protection is suspended.
            self.assertFalse(worker._session_interactive)
            self.assertEqual(worker._suspended_reason, reason)

    def test_unlock_resumes_without_extending_expiry_or_changing_power_plan(self):
        worker = self.make()
        deadline = worker._deadline
        with patch.object(module, '_interactive_session', side_effect=[(False, 'locked_or_secure_desktop'), (True, None)]), patch.object(ctypes, 'windll'), patch.object(worker, '_powercfg_set_monitor_timeout') as policy:
            worker._step()
            worker._step()
        worker._keep_awake_tick.assert_called_once()
        worker._jiggle_tick.assert_called_once()
        self.assertEqual(worker._deadline, deadline)
        self.assertTrue(worker._session_interactive)
        policy.assert_not_called()

    def test_native_session_probe_checks_connection_user_and_closes_desktop(self):
        import win32ts
        probe = self._native_probe
        with patch.object(win32ts, 'WTSQuerySessionInformation', side_effect=[4]):
            self.assertEqual(probe(), (False, 'session_disconnected'))
        with patch.object(win32ts, 'WTSQuerySessionInformation', side_effect=[0, '']):
            self.assertEqual(probe(), (False, 'no_signed_in_user'))
        with patch.object(win32ts, 'WTSQuerySessionInformation', side_effect=[0, 'signed-in']), patch.object(ctypes, 'windll') as api:
            api.user32.OpenInputDesktop.return_value = 0
            self.assertEqual(probe(), (False, 'locked_or_secure_desktop'))
        def name(handle, kind, buffer, size, needed):
            buffer.value = 'Default'
            return 1
        with patch.object(win32ts, 'WTSQuerySessionInformation', side_effect=[0, 'signed-in']), patch.object(ctypes, 'windll') as api:
            api.user32.OpenInputDesktop.return_value = 42
            api.user32.GetUserObjectInformationW.side_effect = name
            self.assertEqual(probe(), (True, None))
            api.user32.CloseDesktop.assert_called_once_with(42)

    def test_locked_timer_can_expire_and_does_not_restart_on_unlock(self):
        worker = self.make()
        worker._deadline = 100
        with patch.object(module.time, 'monotonic', return_value=101), patch.object(module, '_interactive_session', side_effect=[(False, 'locked_or_secure_desktop'), (True, None)]), patch.object(ctypes, 'windll'):
            worker._step()
            worker._step()
        self.assertFalse(worker.active)
        self.assertTrue(worker._expired)
        worker._keep_awake_tick.assert_not_called()
        worker._jiggle_tick.assert_not_called()

    def test_the_timer_counts_from_the_last_real_input(self):
        """2026-12-15: the hour ran from the resume, so it expired while the user was working and the PC slept a few
        minutes later. Now real input moves the deadline to last input + duration; idle time does not."""
        worker = self.make()
        worker._session_interactive = True
        worker.duration_seconds, worker._deadline = 3600, 3700            # resumed at t=100
        with patch.object(module.time, 'monotonic', return_value=3650), patch.object(ctypes, 'windll'):
            worker._user_idle_seconds = MagicMock(return_value=10.0)      # the user typed 10 s ago
            worker._step()
        self.assertTrue(worker.active)
        self.assertEqual(worker._deadline, 3650 - 10 + 3600)
        with patch.object(module.time, 'monotonic', return_value=7300), patch.object(ctypes, 'windll'):
            worker._user_idle_seconds = MagicMock(return_value=3660.0)    # then away: idle past the duration
            worker._step()
        self.assertFalse(worker.active)
        self.assertTrue(worker._expired)

    def test_no_idle_reading_or_unlimited_keeps_the_deadline(self):
        worker = self.make()
        worker._session_interactive = True
        worker._deadline = 3700
        worker._user_idle_seconds = MagicMock(side_effect=OSError('GetLastInputInfo failed'))
        with patch.object(module.time, 'monotonic', return_value=200), patch.object(ctypes, 'windll'):
            worker._step()
        self.assertEqual(worker._deadline, 3700)
        worker.duration_seconds, worker._deadline = 0, None
        worker._user_idle_seconds = MagicMock(return_value=1.0)
        with patch.object(module.time, 'monotonic', return_value=300), patch.object(ctypes, 'windll'):
            worker._step()
        self.assertIsNone(worker._deadline)
        self.assertTrue(worker.active)

    def test_invalid_duration_does_not_mutate(self):
        worker = self.make()
        with patch.object(module, '_W', worker), patch.object(module, '_WIN', True):
            for duration in [-1, 'invalid', 604801]:
                self.assertFalse(module.resume({'duration_seconds': duration}, {})['ok'])


if __name__ == '__main__':
    unittest.main()
