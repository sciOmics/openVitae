import { createReactComponent } from "@tabler/icons-react";

/* Glyphs Tabler doesn't have, drawn on its 24 px grid so they sit with its icons. */

/** A tied belt with a rank stripe on one tail: BJJ. */
export const IconBelt = createReactComponent("outline", "belt", "Belt", [
  ["path", { d: "M3 9h18", key: "svg-0" }],
  ["path", { d: "M3 12h18", key: "svg-1" }],
  ["rect", { x: "10", y: "7.5", width: "4", height: "6", rx: "1", key: "svg-2" }],
  ["path", { d: "M11 13.5l-3 7", key: "svg-3" }],
  ["path", { d: "M13 13.5l3 7", key: "svg-4" }],
  ["path", { d: "M8.6 19l1.8 .8", key: "svg-5" }],
]);

/** A boxing glove: Muay Thai and other striking. */
export const IconGlove = createReactComponent("outline", "glove", "Glove", [
  ["path", { d: "M9 11v-2.5a5.5 5.5 0 0 1 5.5 -5.5a4.5 4.5 0 0 1 4.5 4.5v5.5a3 3 0 0 1 -3 3", key: "svg-0" }],
  ["path", { d: "M9 11a2.5 2.5 0 0 0 0 5h7", key: "svg-1" }],
  ["path", { d: "M9.5 16v5h7v-5", key: "svg-2" }],
  ["path", { d: "M12.5 7h3.5", key: "svg-3" }],
]);
