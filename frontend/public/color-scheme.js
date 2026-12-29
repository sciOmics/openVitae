// Runs before the app, so it starts in the right scheme instead of flashing white in the dark.
// A separate file because the server allows no inline scripts. The keys and colours are the
// app's own: src/lib/appearance.ts and src/theme.ts.
(function () {
  var scheme = null;
  var theme = null;
  var colors = null;
  try {
    scheme = localStorage.getItem("openvitae-color-scheme");
    theme = localStorage.getItem("openvitae-theme");
    colors = localStorage.getItem("openvitae-discipline-colors");
  } catch (e) {
    // Storage is off: follow the device.
  }
  var dark =
    scheme === "dark" ||
    (scheme !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  var root = document.documentElement;
  root.setAttribute("data-mantine-color-scheme", dark ? "dark" : "light");
  if (colors !== "off") root.setAttribute("data-discipline-colors", "");
  // The header's colour, for the browser bar and the status bar.
  var surfaces = { vitae: "#1B2120", ember: "#1E1B19", midnight: "#0E0E14", chalk: "#191919" };
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? surfaces[theme] || surfaces.vitae : "#FFFFFF");
})();
