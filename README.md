# E EDITOR by ENAIPOSHA
## Install (Termux)
    bash setup.sh
    npm start
Open http://127.0.0.1:8080 in Chrome, paste the token, then Add to Home Screen.
## Emmet (HTML and CSS files)
Type `!` and press Tab for the HTML5 boilerplate. Also `ul>li*3`, `.card`, `m10`.
## Data safety
Backups: ~/e-projects/.e/backup (at most one per file every 5 minutes). Deleted files: ~/e-projects/.e/trash.
## Limitations
The terminal is not a PTY. Not built yet: React, TypeScript and Tailwind templates, multiple terminals, guided conflict resolution.
Push needs GitHub sign-in done once in Termux: pkg install gh && gh auth login
