// media/video page entry: the player modules live under ./video/ (native ES modules).
window.AppUIReady.then(function () {
  return import('./video/main.js?v=5');
}).catch(function (error) {
  (window.AppUILogger?.console('media/video') || console).error('Video page failed to load', error);
});
