import { useId } from "react";

type Props = { href: string; published: boolean; what: "lesson" | "Trail"; points: number };

/** The SCORM download and the steps to place the package in Canvas. */
export function ScormExport({ href, published, what, points }: Props) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        SCORM package for the Canvas gradebook
      </h2>
      <p className="text-sm">
        A SCORM package places this {what} in Canvas as an assignment. Students start with their Canvas name
        and no form, and the score lands in the Canvas gradebook with no token and no CSV.
      </p>
      {published ? (
        <a
          href={href}
          download
          className="self-start rounded-lg border px-3 py-1.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Download SCORM package (.zip)
        </a>
      ) : (
        <p className="text-sm">Publish the {what} first. Then download the package.</p>
      )}
      <details className="rounded-lg border bg-card px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium">Steps in Canvas</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Download the package. Leave the file zipped.</li>
          <li>In your Canvas course, choose SCORM in the course navigation.</li>
          <li>Choose Upload and pick the zip file.</li>
          <li>When the upload finishes, choose Import as a graded assignment.</li>
          <li>
            Open the new assignment, set the points
            {points > 0 ? ` (this ${what} is worth ${points})` : ""} and publish the assignment.
          </li>
          <li>Open the assignment in Student View and finish the {what} once to test the score.</li>
        </ol>
        <p className="mt-2 text-muted-foreground">
          Good to know: Canvas receives the score when a student finishes. A Free Response you grade later
          updates in Canvas the next time the student opens the assignment. The package holds a link to this{" "}
          {what}, so later edits show up with no new upload. Students need an internet connection.
        </p>
      </details>
    </section>
  );
}
