#!/bin/sh
set -eu

usage() {
  printf '%s\n' 'Usage: slides-render-pptx <deck.pptx>' \
    'Writes a PDF beside the deck and 60 dpi PNGs and 2x2 contact sheets under node_modules/.cache/decks/.' \
    'Linux: offline LibreOffice Impress via bwrap. macOS: opens Microsoft PowerPoint; ask first.'
}

if [ "$#" -eq 1 ] && [ "$1" = --help ]; then
  usage
  exit 0
fi
if [ "$#" -ne 1 ] || [ ! -f "$1" ] || [ "${1%.pptx}" = "$1" ]; then
  usage >&2
  exit 1
fi

case "$1" in /*) PPTX=$1 ;; *) PPTX=./$1 ;; esac
PPTX=$(CDPATH='' cd -P "$(dirname "$PPTX")" && pwd)/${PPTX##*/}
NAME=${PPTX##*/}
NAME=${NAME%.pptx}
case "$NAME" in ''|.|..) echo 'Expected a deck name before .pptx' >&2; exit 1 ;; esac
PDF=${PPTX%.pptx}.pdf
REPO_ROOT=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
CACHE=$REPO_ROOT/node_modules/.cache/decks
OUT=$CACHE/$NAME

check_destinations() {
  [ ! -L "$OUT" ] || { echo "Refusing symlinked output: $OUT" >&2; exit 1; }
  [ ! -d "$PDF" ] || { echo "Expected a PDF file, not a directory: $PDF" >&2; exit 1; }
}

check_destinations
mkdir -p "$CACHE"
WORK=$(mktemp -d "$CACHE/.render-XXXXXXXX")
trap 'rm -rf "$WORK"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
case $(uname -s) in
Linux)
  TMPPDF=$WORK/deck.pdf
  bwrap --unshare-net --unshare-pid --die-with-parent --ro-bind /usr /usr --ro-bind /etc/fonts /etc/fonts \
    --ro-bind-try /lib /lib --ro-bind-try /lib64 /lib64 --ro-bind-try /bin /bin \
    --ro-bind-try "$HOME/.local/share/fonts" /home/render/.local/share/fonts \
    --bind "$WORK" /out --ro-bind "$PPTX" /in/deck.pptx --tmpfs /tmp --dev /dev --proc /proc \
    --chdir /out --clearenv --setenv HOME /home/render --setenv LANG C.UTF-8 \
    --setenv PATH /usr/bin:/bin --setenv SAL_USE_VCLPLUGIN svp \
    /usr/bin/soffice -env:UserInstallation=file:///tmp/lo --headless \
    --convert-to pdf:impress_pdf_Export --outdir /out /in/deck.pptx
  ;;
Darwin)
  # PowerPoint caches a reopened path and its sandbox refuses /private/tmp.
  COPY=${PPTX%.pptx}.render-$$.pptx
  TMPPDF=${COPY%.pptx}.pdf
  if [ -e "$TMPPDF" ] || [ -L "$TMPPDF" ] || [ -e "$COPY" ] || [ -L "$COPY" ]; then
    echo "Temporary PowerPoint paths are already in use: $COPY, $TMPPDF" >&2
    exit 1
  fi
  (umask 077; set -C; : > "$COPY")
  trap 'rm -f "$COPY" "$TMPPDF"; rm -rf "$WORK"' EXIT
  cp "$PPTX" "$COPY"
  osascript - "$COPY" "$TMPPDF" "${COPY##*/}" <<'EOF'
on run argv
  -- PowerPoint tries to evaluate POSIX file itself if coerced inside its tell block.
  set copyFile to POSIX file (item 1 of argv)
  set pdfFile to POSIX file (item 2 of argv)
  set copyName to item 3 of argv
  tell application "Microsoft PowerPoint"
    open copyFile
    repeat 60 times
      if exists presentation copyName then exit repeat
      delay 0.5
    end repeat
    try
      save presentation copyName in pdfFile as save as PDF
    on error errMsg number errNum
      if exists presentation copyName then close presentation copyName saving no
      error errMsg number errNum
    end try
    close presentation copyName saving no
  end tell
end run
EOF
  ;;
*) echo 'Deck rendering requires Linux or macOS' >&2; exit 1 ;;
esac

# Impress can exit successfully without writing a PDF.
[ -s "$TMPPDF" ] || { echo "No PDF produced for $PPTX" >&2; exit 1; }

SCRIPT=$0
while [ -L "$SCRIPT" ]; do
  TARGET=$(readlink "$SCRIPT")
  case "$TARGET" in /*) SCRIPT=$TARGET ;; *) SCRIPT=$(dirname "$SCRIPT")/$TARGET ;; esac
done
mkdir "$WORK/pages"
pdftoppm -r 60 -png "$TMPPDF" "$WORK/pages/p"
uv run --with pillow python -I "$(dirname "$SCRIPT")/render-pptx-sheet.py" "$WORK/pages" "$REPO_ROOT"
check_destinations
mkdir -p "$OUT"
rm -f "$OUT"/p-*.png "$OUT"/sheet-*.png
mv "$WORK/pages"/*.png "$OUT/"
mv -f "$TMPPDF" "$PDF"
printf '%s\n' "$PDF" "$OUT"
