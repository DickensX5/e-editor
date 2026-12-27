#!/data/data/com.termux/files/usr/bin/bash
set -e
cd "$(dirname "$0")"
[ -n "$TERMUX_VERSION" ] || { echo "Run this inside Termux"; exit 1; }
echo "Architecture: $(uname -m)"
command -v node >/dev/null || pkg install -y nodejs-lts
command -v zip >/dev/null || pkg install -y zip
command -v unzip >/dev/null || pkg install -y unzip
command -v git >/dev/null || pkg install -y git
npm install
npm run build
echo "Done. Start with: npm start"
