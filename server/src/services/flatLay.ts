import type { GarmentInput } from "../domain/types.js";
import { palette } from "../domain/colorTheory.js";
export function flatLay(g: GarmentInput) {
  const c = g.category,
    color = palette.find((p) => p.name === g.primaryColor)!.hex;
  const tee = ["tee", "breton"].includes(c);
  let outline = tee
    ? "M65 36L88 24Q100 34 112 24L136 36L159 62L140 76L130 64L132 146Q101 151 68 146L70 63L60 76L41 63Z"
    : "M67 35L88 24Q100 30 112 24L133 35Q140 39 145 56L162 133L147 138L128 78L132 147Q100 153 68 147L72 78L53 138L38 133L55 55Q58 42 67 35Z";
  let details = '<path d="M87 26Q100 48 113 26 M70 142Q100 147 130 142"/>';
  if (["oxford", "chambray", "chore", "topcoat", "harrington"].includes(c)) {
    details =
      '<path d="M87 24L99 34L90 45L79 32 M113 24L101 34L110 45L121 32 M100 34V145"/>' +
      [52, 71, 90, 109, 128]
        .map(
          (y) =>
            '<circle cx="103" cy="' + y + '" r="1.6" fill="currentColor"/>',
        )
        .join("");
    if (c === "chore" || c === "oxford" || c === "chambray")
      details += '<path d="M109 55H125V70L118 74L109 70Z"/>';
    if (c === "chore")
      details +=
        '<path d="M74 100H92V119Q82 124 74 119Z M108 100H127V119Q116 124 108 119Z"/>';
    if (c === "topcoat") {
      outline = outline.replaceAll("147", "164").replace("153", "169");
      details +=
        '<path d="M83 28L76 50L86 53L82 58L100 84L119 49L114 48L121 40L115 27 M74 104L89 97 M111 97L126 104"/>';
    }
  }
  if (["hoodie", "shell"].includes(c))
    details =
      '<path d="M78 35Q77 6 100 9Q121 8 123 35L100 47Z" fill="' +
      color +
      '"/><path d="M87 32Q100 16 114 32L100 44Z M100 47V148 M78 112L88 97 M122 112L112 97 M91 40L89 59 M109 40L111 59"/>';
  if (c === "fisherman") {
    details += '<path d="M68 140Q100 147 132 140 M68 136Q100 143 132 136"/>';
    for (const x of [79, 91, 103, 115])
      details +=
        '<path transform="translate(' +
        x +
        ' 44)" d="M0 0q9 7 0 14t0 14t0 14t0 14t0 14t0 14 M4 0q-9 7 0 14t0 14t0 14t0 14t0 14t0 14" opacity=".55"/>';
  }
  if (c === "harrington") {
    outline = outline.replace(
      "L132 147Q100 153 68 147",
      "L132 133Q100 139 68 133",
    );
    details =
      '<path d="M87 24L101 34L114 24 M101 34V133 M68 127Q100 133 132 127 M73 116L87 105 M115 105L128 116"/>';
  }
  if (c === "cardigan")
    details += '<path d="M87 26L100 66L114 26 M100 66V145"/>';
  if (c === "quarterzip" || c === "mockneck")
    details +=
      '<path d="M87 28V18Q100 21 113 18V28Z" fill="' +
      color +
      '"/>' +
      (c === "quarterzip" ? '<path d="M100 20V61"/>' : "");
  if (g.slot === "bottom") {
    const end = c === "shorts" ? 95 : 155;
    outline =
      "M67 23Q100 27 133 23L142 " +
      end +
      "L111 " +
      (end + 1) +
      "L100 77L88 " +
      (end + 1) +
      "L58 " +
      end +
      "Z";
    details =
      '<path d="M67 31Q101 35 133 31 M100 32V66Q111 63 109 36 M83 32Q79 49 65 53 M117 32Q121 49 135 53"/>';
    if (c === "chinos" || c === "trousers")
      details += '<path d="M85 39L78 144 M115 39L124 144"/>';
    if (c === "fatigue")
      details += '<path d="M66 57H86V82H63 M135 57H115V82H138"/>';
  }
  if (g.slot === "footwear") {
    outline =
      c === "boots"
        ? "M49 40L88 41L88 87Q99 103 139 110Q161 116 151 131Q116 141 85 132L46 131L43 116Z"
        : "M40 81Q50 70 61 85Q78 99 91 78L109 94Q122 106 146 110Q160 114 155 129Q104 142 43 127Q36 110 40 81Z";
    details =
      '<path d="M42 121Q97 135 154 121"/>' +
      (c === "boots"
        ? '<path d="M55 49H77L76 88Q64 96 56 84Z"/>'
        : c === "loafers"
          ? '<path d="M83 85L75 104L96 112L106 94 M85 98L94 100"/>'
          : '<path d="M81 89L98 94 M87 95L104 100 M94 101L112 106"/>');
  }
  if (c === "belt") {
    outline = "M26 91Q80 60 168 78L171 93Q85 78 32 108Z";
    details =
      '<rect x="27" y="85" width="27" height="25" rx="5" stroke="#ba935f" stroke-width="5" transform="rotate(-20 27 85)"/>';
  }
  if (c === "scarf") {
    outline = "M65 26L101 21L132 139L100 150L84 84L75 147L44 143Z";
    details =
      '<path d="M65 31L48 139 M98 27L126 137 M46 139L73 144 M100 144L130 135"/>';
  }
  const pattern =
    c === "breton"
      ? '<path d="M0 3H200" stroke="#fff3d7" stroke-width="3"/>'
      : '<path d="M0 0L3 3M4 1L6 3" stroke="white" opacity=".2"/>';
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 180"><title>' +
    g.name +
    '</title><defs><filter id="s" x="-30%" y="-30%" width="170%" height="170%"><feDropShadow dx="1" dy="4" stdDeviation="3" flood-opacity=".18"/></filter><pattern id="p" width="6" height="' +
    (c === "breton" ? 9 : 5) +
    '" patternUnits="userSpaceOnUse">' +
    pattern +
    '</pattern><linearGradient id="l"><stop stop-color="#fff" stop-opacity=".18"/><stop offset=".48" stop-opacity=".07"/><stop offset=".8" stop-color="#fff" stop-opacity=".09"/><stop offset="1" stop-opacity=".15"/></linearGradient></defs><g filter="url(#s)"><path d="' +
    outline +
    '" fill="' +
    color +
    '" stroke="#312e29" stroke-opacity=".35"/><path d="' +
    outline +
    '" fill="url(#p)"/><path d="' +
    outline +
    '" fill="url(#l)"/><g fill="none" stroke="' +
    (["black", "navy", "charcoal", "indigo", "forest", "brown"].includes(
      g.primaryColor,
    )
      ? "#a49f93"
      : "#675f51") +
    '" stroke-opacity=".8" stroke-width="1.5">' +
    details +
    "</g></g></svg>"
  );
}
