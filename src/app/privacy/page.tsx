import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = { title: "Privacy" };

const CONTACT = (process.env.PRIVACY_CONTACT_EMAIL ?? "").trim();
const validContact = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(CONTACT) ? CONTACT : "";

const h2 = "mt-4 text-xl font-semibold";
const list = "flex list-disc flex-col gap-1.5 pl-6";

/** A plain-language notice for students. Keep it true: change this page when the data changes. */
export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-3 px-4 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Privacy</h1>
        <p className="text-muted-foreground">
          Switchback is a tool your instructor uses for video lessons. This page says what the site keeps
          about you as a student, who sees it and how to have it removed.
        </p>

        <h2 className={h2}>What Switchback keeps</h2>
        <ul className={list}>
          <li>Your name and email, as you typed them or as your school&apos;s Canvas sent them.</li>
          <li>Your Canvas user ID, when you open a lesson from Canvas.</li>
          <li>Your answers, scores, attempts and the time you spent in a lesson.</li>
          <li>How far you watched each video, so the lesson resumes where you stopped.</li>
          <li>Discussion posts, class notes and upvotes you choose to post.</li>
        </ul>

        <h2 className={h2}>What Switchback does not do</h2>
        <ul className={list}>
          <li>No ads and no ad tracking.</li>
          <li>No sale or sharing of your data for marketing.</li>
          <li>No passwords for students. There is no student account to break into.</li>
        </ul>

        <h2 className={h2}>Who sees your work</h2>
        <ul className={list}>
          <li>Your instructor sees your name, email, answers, scores, posts and notes.</li>
          <li>
            Classmates see your discussion posts with your name, and your class notes with your first name and
            last initial. They never see your answers, scores or email.
          </li>
          <li>Your score goes to Canvas when your instructor connects the lesson to Canvas.</li>
        </ul>

        <h2 className={h2}>Videos</h2>
        <p>
          Videos play from YouTube or Vimeo inside the page. Those services set their own cookies and follow
          their own privacy policies.
        </p>

        <h2 className={h2}>AI features</h2>
        <p>
          Your instructor may use an AI model (Claude, from Anthropic) to draft questions from a video&apos;s
          captions. No student data is part of this. Your instructor may also ask for a summary of where the
          class got confused. For this summary the text of class notes goes to Anthropic after Switchback
          removes names, emails and mentions. Answers, scores and discussion posts are never sent.
        </p>

        <h2 className={h2}>Cookies</h2>
        <p>
          One cookie keeps your place in a lesson on this browser. There are no advertising or analytics
          cookies from Switchback.
        </p>

        <h2 className={h2}>Where the data lives</h2>
        <p>
          The site runs on Vercel and the database on Supabase, both cloud hosting companies. Your record
          stays until your instructor deletes it.
        </p>

        <h2 className={h2}>Seeing or removing your record</h2>
        <p>
          Ask your instructor. Your instructor is able to show you what the site holds and to delete your
          record for good. A score already sent to Canvas stays in Canvas under your school&apos;s rules.
          {validContact && (
            <>
              {" "}
              Questions about this site go to{" "}
              <a href={`mailto:${validContact}`} className="font-medium underline underline-offset-4">
                {validContact}
              </a>
              .
            </>
          )}
        </p>
      </main>
    </>
  );
}
