import { describe, expect, it } from "vitest";
import { configSchemas } from "@/lib/interactions/schema";
import { fillBlankFromBrackets, fillBlankToBrackets } from "./fill-blank";

const options = { caseSensitive: false, partialCredit: true };

describe("fill-in-the-blank bracket syntax", () => {
  it("turns brackets into blanks with accepted answers", () => {
    const config = fillBlankFromBrackets(
      "Plants take in [carbon dioxide | CO2] during [photosynthesis].",
      options,
    );
    expect(config).toEqual({
      text: "Plants take in {{b1}} during {{b2}}.",
      blanks: [
        { id: "b1", accepted: ["carbon dioxide", "CO2"], caseSensitive: false },
        { id: "b2", accepted: ["photosynthesis"], caseSensitive: false },
      ],
      partialCredit: true,
    });
    expect(configSchemas.FILL_BLANK.safeParse(config).success).toBe(true);
  });

  it("round-trips back to brackets for editing", () => {
    const source = "The gas is [CO2|carbon dioxide] and the season is [summer].";
    expect(fillBlankToBrackets(fillBlankFromBrackets(source, options))).toBe(source);
  });

  it("produces a config the schema refuses when a blank has no answer or there are no blanks", () => {
    expect(
      configSchemas.FILL_BLANK.safeParse(fillBlankFromBrackets("Empty [ ] blank", options)).success,
    ).toBe(false);
    expect(configSchemas.FILL_BLANK.safeParse(fillBlankFromBrackets("No blanks here", options)).success).toBe(
      false,
    );
  });
});
