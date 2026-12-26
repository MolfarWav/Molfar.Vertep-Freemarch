// The trade of the buildings that have a keeper: a person made at the door the first time and the same one
// after. The key carries the building's kind and its number among that kind in the quarter, with a hyphen so that
// `meetFolk` never drops a keeper to make room for a passer-by.
export const KEEPERS: Record<string, string> = {
  smithy: "smith", inn: "innkeeper", tavern: "innkeeper", chapel: "priest", shrine: "priest",
  markethall: "merchant", storehouse: "merchant", tailor: "merchant", butcher: "merchant", tannery: "merchant",
  // the crafts and the offices: a shop where the trade has one (`SHOPS` of land), else a person to talk to
  bakery: "baker", alchemist: "herbalist", potter: "potter", dyer: "dyer", scribe: "scribe",
  temple: "priest", monastery: "priest", townhall: "elder", manor: "noble", barracks: "soldier", keep: "soldier", tower: "guard",
  lighthouse: "guard", stonemason: "porter", boathouse: "porter", workshop: "man", bathhouse: "woman",
  windmill: "farmer", mill: "farmer", greenhouse: "farmer",
};
/** The houses where a household lives: a knock at the door makes the family's speaker the first time and the same one after. */
export const HOMES = new Set(["house", "cottage", "farmhouse"]);
