# Calling Card

A one-page personal profile in semantic HTML and plain CSS: about, skills, projects and contact, easy to read on a phone and easy to use with a keyboard.

Built for: Workora Web Development, Task 1 (Personal Profile Page in HTML and CSS)

**See it live:** https://samiksharawat078-arch.github.io/calling-card/


![Calling Card in a browser](images.png)

## What it does

- Semantic HTML: header, nav, main with four sections, and footer
- A head that phones and search engines understand: language, viewport, title and description
- Project cards with pictures that have alt text and a fixed shape while they load
- Colours named once with custom properties, and lines short enough to read
- A skills list that wraps and a project grid that fits any width, mobile first
- A visible outline for keyboard users, and a link to skip to the content

## Running it locally

You need Node.js 20 or newer for the small web server and the checks. There is nothing to install with npm.

1. In this folder, run `node serve.mjs`.
2. Open http://localhost:8080 in your browser.
3. Run the checks: `node check.mjs`.

## How I checked it

- `node check.mjs` passed all 28 checks.
- I checked the page at 360px wide and used Tab to test keyboard navigation and visible focus.

## What this project taught me

I learned to structure a page with semantic HTML and style it using CSS variables, Flexbox, and Grid. I had to check carefully that the layout stayed readable on a phone and usable with a keyboard. Next, I want to improve the design and build more interactive projects.
