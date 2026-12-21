// office/meeting_video page entry: the player modules live under ./video/ (native ES modules).
window.AppUIReady.then(function () {
  return import('./video/main.js?v=7');
}).catch(function (error) {
  (window.AppUILogger?.console('office/meeting_video') || console).error('Video page failed to load', error);
});
