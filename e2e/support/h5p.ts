import { crc32, deflateRawSync } from "node:zlib";

// Builds a small .h5p package (a zip with compressed entries, as H5P writes them) for tests.

function zip(files: { name: string; text: string }[]): Buffer {
  const locals: Buffer[] = [];
  const entries: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const plain = Buffer.from(file.text);
    const packed = deflateRawSync(plain);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(plain), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(plain.length, 22);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(plain), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(plain.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, name, packed);
    entries.push(entry, name);
    offset += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(entries);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const at = (from: number, library: string, params: object, title: string) => ({
  duration: { from, to: from + 10 },
  action: { library, params, metadata: { title } },
});

/** An Interactive Video with three parts that come over and one that does not. */
export function h5pInteractiveVideo(title: string): Buffer {
  const content = {
    interactiveVideo: {
      video: { files: [{ path: "https://www.youtube.com/watch?v=x1SgmFa0r04", mime: "video/YouTube" }] },
      assets: {
        interactions: [
          at(
            12,
            "H5P.MultiChoice 1.16",
            {
              question: "<p>Which layer holds the most roots?</p>",
              answers: [
                { text: "<div>Topsoil</div>", correct: true },
                { text: "<div>Bedrock</div>", correct: false },
              ],
            },
            "Roots",
          ),
          at(
            30,
            "H5P.Blanks 1.14",
            { text: "<p>Complete the sentence.</p>", questions: ["<p>Water runs *downhill/down*.</p>"] },
            "Flow",
          ),
          at(45, "H5P.TrueFalse 1.8", { question: "<p>Clay drains fast.</p>", correct: "false" }, "Clay"),
          at(60, "H5P.DragQuestion 1.14", {}, "Sort the horizons"),
        ],
      },
    },
  };
  return zip([
    { name: "h5p.json", text: JSON.stringify({ title, mainLibrary: "H5P.InteractiveVideo" }) },
    { name: "content/content.json", text: JSON.stringify(content) },
    { name: "H5P.InteractiveVideo-1.26/library.json", text: JSON.stringify({ filler: "x".repeat(20000) }) },
  ]);
}

/** A different H5P type, which Switchback refuses. */
export function h5pOtherType(): Buffer {
  return zip([
    { name: "h5p.json", text: JSON.stringify({ title: "Slides", mainLibrary: "H5P.CoursePresentation" }) },
    { name: "content/content.json", text: "{}" },
  ]);
}
