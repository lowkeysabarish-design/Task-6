# T6: Study Assistant Testing Release
Project: 26T-M2-AD-P03, AI-Powered Student Productivity App ("Orbit")
Assigned task: Integrate an AI-powered feature, perform testing and prepare a production release build
Main output: Release-ready mobile application

## What was built
- The study assistant uses fixed rules, not a trained model. It answers from the student's own tasks and exams: overdue work, what to study today, due this week, progress, courses, exams and study tips. Nothing leaves the device.
- The timetable builder gives more sessions to subjects whose exams are closer.
- Testing: 10 automated tests (`npm test`) cover sign-up, login, roles, validation, privacy and device accounts.
- Release preparation: deployment config for Render, installable PWA, and the single-file offline build.

## Where to find it (`project/` folder)
- `app.js` line 1266 `coachReply`, 1307 `askCoach`, 850 `renderCoach`; line 1334 `handleGenerator`
- `tests/api.test.js`, `tests/local-auth.test.js`
- `package.json` (scripts: `start`, `test`, `build:offline`)
- `render.yaml`, `DEPLOY.md` (production deployment)

## How to run and check it
1. Install Node.js 18 or newer.
2. Open a terminal in the `project` folder and run `npm start`.
3. Open http://localhost:4173 in Chrome. (No install step is needed.)
4. Open Study coach and press the quick question buttons, or type your own.
5. In a second terminal inside `project`, run `npm test` and confirm all tests pass.
6. Read `DEPLOY.md` for the production release steps.

## Limits to be aware of
- The AI feature is rule-based (described as such here). No Android or iOS package file is included yet; the release build is the web app and PWA.
