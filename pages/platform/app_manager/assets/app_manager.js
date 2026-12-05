import("./manager/main.js").catch(function(e){
  var b = document.getElementById("app-content-body");
  if (b) b.textContent = "App Manager failed to load: " + e;
});
