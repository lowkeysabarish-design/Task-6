# Deploy Orbit to Render

## What this deploys

Render runs the Node server, which serves the app and stores accounts and tasks. No AI service is used: the study coach answers with built-in rules.

## Deploy

1. Put the project files in a GitHub repository.
2. In Render, choose **New → Blueprint** and connect the repository containing `render.yaml`.
3. Optionally set `MENTOR_INVITE_CODE` when Render prompts for it.
4. Deploy and open the public `onrender.com` address.

## Local development

Run `npm start`, then open http://localhost:4173.

## Run without a server or internet

On a computer, open `index.html` directly in a modern browser and choose **Use Orbit on this device**.

When opened directly as a local file, the normal sign-in and sign-up forms use device-local accounts by default. These accounts and their password hashes stay in that browser profile; they are not shared with the server or other devices. Device-local passwords are only a convenience gate, not server-grade authentication.

### Android

1. On a computer with Node.js installed, run `npm run build:offline` to create `orbit-offline.html`.
2. Transfer that single HTML file to the Android phone (for example, over USB or Bluetooth).
3. Open it from the phone's Files app in Chrome or another modern browser. Sign up or sign in with a device-local account, or choose **Use Orbit on this device** to continue without an account.

The bundle includes the app's styles and scripts, so it needs no server, Node.js, account, or internet on the phone. Keep using the same browser and browser profile to access saved data; it does not sync, and clearing browser data may erase it. Browser support for local HTML files and storage can vary. Mentor features and server account sign-in are unavailable in device-only mode.

## Data and prototype limits

Accounts, tasks and announcements are stored by the server in a JSON file (`data/db.json`, or the path in `DATA_FILE`), so they sync between devices. Render's free plan wipes local files on redeploy and restart, so use a persistent disk or a real database (such as Postgres) before real use.

Mentor sign-up is open by default so you can try the app. For a public deployment, set `MENTOR_INVITE_CODE` on the server and share it only with mentors; sign-up then requires that code.

Run the tests with `npm test`.
