// The *actions* of a line the player writes are shown in italics; nothing else about the line changes.
import { describe, expect, test } from "bun:test";
import { authorPieces, speechPieces } from "../src/lib/authorship";

describe("authorPieces", () => {
  test("a plain line is one spoken piece", () => {
    expect(authorPieces("Good day.")).toEqual([{ act: false, text: "Good day." }]);
  });
  test("an action in paired asterisks is cut out, the rest stays in order", () => {
    expect(authorPieces("*bows* Good day, *smiles* friend.")).toEqual([
      { act: true, text: "bows" }, { act: false, text: " Good day, " }, { act: true, text: "smiles" }, { act: false, text: " friend." },
    ]);
  });
  test("an unpaired asterisk, an empty pair and a pair across lines stay as written", () => {
    expect(authorPieces("5 * 3 is fifteen")).toEqual([{ act: false, text: "5 * 3 is fifteen" }]);
    expect(authorPieces("hm ** well")).toEqual([{ act: false, text: "hm ** well" }]);
    expect(authorPieces("*a\nb*")).toEqual([{ act: false, text: "*a\nb*" }]);
  });
  test("a line that is only an action is one acted piece", () => {
    expect(authorPieces("*nods*")).toEqual([{ act: true, text: "nods" }]);
  });
});

// The words said aloud in a person's reply take their own colour.
describe("speechPieces", () => {
  test("a line with no quotes is one plain piece", () => {
    expect(speechPieces("Slammed a mug on the counter.")).toEqual([{ speech: false, text: "Slammed a mug on the counter." }]);
  });
  test("quoted words are cut out with their marks, the rest stays in order", () => {
    expect(speechPieces(` "You'll take what I pour." He wipes the wood.`)).toEqual([
      { speech: false, text: " " }, { speech: true, text: `"You'll take what I pour."` }, { speech: false, text: " He wipes the wood." },
    ]);
    expect(speechPieces("«Добрий день», — каже вона, „Сідайте“.")).toEqual([
      { speech: true, text: "«Добрий день»" }, { speech: false, text: ", — каже вона, " }, { speech: true, text: "„Сідайте“" }, { speech: false, text: "." },
    ]);
    expect(speechPieces("“Curly,” she said.")).toEqual([{ speech: true, text: "“Curly,”" }, { speech: false, text: " she said." }]);
  });
  test("an open quote, an empty pair and a quote across lines stay plain", () => {
    expect(speechPieces(`He said "wait and left.`)).toEqual([{ speech: false, text: `He said "wait and left.` }]);
    expect(speechPieces(`an empty "" pair`)).toEqual([{ speech: false, text: `an empty "" pair` }]);
    expect(speechPieces(`"a\nb"`)).toEqual([{ speech: false, text: `"a\nb"` }]);
  });
});
