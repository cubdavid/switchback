# Installing Switchback in Canvas with LTI 1.3

This guide is for a Canvas admin. The install takes about ten minutes. Replace
`https://switchback2.vercel.app` with the address of your Switchback site when the address differs.

## What the tool does

- Instructors add a Switchback lesson or Trail to a course from the assignment screen.
- Students open the activity inside Canvas with no extra sign-in.
- Switchback sends each student's score to the Canvas gradebook.

## What Switchback receives and stores

| Data                         | Why                                           |
| ---------------------------- | --------------------------------------------- |
| Student name and email       | The instructor's roster and gradebook         |
| LTI user ID (an opaque code) | Matching a returning student to their work    |
| Course role                  | Teachers preview. Only student work is graded |
| Gradebook column address     | Sending the score to the right assignment     |

Switchback stores answers and scores for instruction only. Switchback never receives passwords,
student ID numbers or grades from other assignments. Each student record is deletable on request.

## Scopes the tool asks for

- `https://purl.imsglobal.org/spec/lti-ags/scope/lineitem` (read and create its own gradebook column)
- `https://purl.imsglobal.org/spec/lti-ags/scope/score` (send a score)

The tool asks for no roster access (no Names and Role Provisioning Services) and no Canvas API access.

## Step 1. Create the developer key

1. In Canvas, open **Admin**, choose your account, then **Developer Keys**.
2. Choose **+ Developer Key**, then **+ LTI Key**.
3. Set **Method** to **Enter URL**.
4. Paste this address into **JSON URL**:
   `https://switchback2.vercel.app/api/lti/config.json`
5. Enter a key name such as "Switchback" and choose **Save**.
6. Turn the key **ON**.
7. Copy the number in the **Details** column. This is the **client ID**.

Manual entry, when your process requires manual entry in place of the JSON URL:

| Field                         | Value                                                                                                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Redirect URI                  | `https://switchback2.vercel.app/api/lti/launch`                                                                                                                         |
| Target Link URI               | `https://switchback2.vercel.app/api/lti/launch`                                                                                                                         |
| OpenID Connect Initiation URL | `https://switchback2.vercel.app/api/lti/login`                                                                                                                          |
| JWK Method                    | Public JWK URL                                                                                                                                                          |
| Public JWK URL                | `https://switchback2.vercel.app/api/lti/jwks`                                                                                                                           |
| LTI Advantage Services        | "Can create and view assignment data in the gradebook associated with the tool" and "Can create and update submission results for assignments associated with the tool" |
| Privacy Level                 | Public (the tool needs name and email)                                                                                                                                  |
| Placements                    | Assignment Selection and Link Selection, both with message type `LtiDeepLinkingRequest`                                                                                 |

## Step 2. Install the tool

1. Open **Admin**, **Settings**, then the **Apps** tab.
2. Choose **View App Configurations**, then **+ App**.
3. Set **Configuration Type** to **By Client ID**.
4. Paste the client ID from Step 1 and choose **Submit**, then **Install**.

Installing in one course first works too: use **Settings**, **Apps** inside the course.

## Step 3. Send the client ID to the instructor

The instructor signs in to Switchback, opens **LTI connection**, chooses "Canvas hosted by
Instructure" and enters the client ID. No secret changes hands. Switchback and Canvas verify each
other with public keys.

## Step 4. The instructor adds an activity

1. In a course, create an assignment and set the points.
2. Under **Submission Type**, choose **External Tool**, then **Find**, then **Switchback**.
3. Pick a published lesson or Trail and save.

## How scores flow

- A score goes to the gradebook when a student finishes the lesson or the whole Trail.
- When a free response waits on the instructor, the automatic points go first. Canvas shows the
  submission as needing grading. The full score follows after the instructor grades in Switchback.
- Canvas scales the score to the assignment's points (Switchback sends points earned and points
  possible).
- A teacher who opens the assignment sees a preview. A preview never sends a score.

## Removing the tool

Delete the app under **Settings**, **Apps**, then delete or turn off the developer key. Students'
scores already in the gradebook stay.

## Trouble

| What you see                                      | Cause and fix                                                                                                                                                                                               |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "This LMS is not registered with Switchback yet." | The instructor has not entered the client ID in Switchback (Step 3).                                                                                                                                        |
| "Switchback has no instructor account for ..."    | The instructor's Canvas email differs from their Switchback sign-in. They enter the Canvas email under LTI connection.                                                                                      |
| "The LMS did not say who you are."                | The key's privacy level is not Public.                                                                                                                                                                      |
| No score in the gradebook                         | The assignment has no points, the student has not finished, or the student opened a share link outside Canvas. The instructor opens the grades page in Switchback and chooses "Send scores to the LMS now". |
