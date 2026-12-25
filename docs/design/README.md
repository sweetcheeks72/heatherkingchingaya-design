# How a design change is made

1. Draw it in `system.src.html`: labelled options, every state, light and dark, phone and computer, only colours from `styles.css`.
2. `python3 scripts/build_design_system.py` makes `system.html`: that page plus every real screen of the website, taken from the
   website itself, so a drawing can never drift from the site. Open the file in a browser; it needs nothing else.
3. The owner chooses. Write the choice, its date and what was rejected into the page and `rulings.json`.
4. Only then change the website, and build `system.html` again.

`history/` holds the drawings and pictures of November 2026.
