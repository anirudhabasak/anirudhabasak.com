# anirudhabasak.com

A folder of Markdown files that turns into a blog. One dependency (`marked`), no database, no accounts.

## Writing

Every post is one file in `posts/`. The file name is the URL: `posts/2026.md` becomes `anirudhabasak.com/2026`.

```
---
title: Reflecting on 2026
date: 2026-12-26
---

Write here.
```

- **Leave out `title`** for a quick thought. It appears in full on the home page.
- **`draft: true`** keeps a post off the site. If this repository is public, people can still read the draft here.
- **`page: true`** makes a standing page like `/travel` or `/uses`: no date, and not listed on the home page.
- **`links:`** followed by indented `Name: address` lines lists links under the title.
- **`share: share/2026.jpg`** is the 1200 × 630 picture shown when the post is shared, kept in `site/share/`. Without it, the home page's picture is used.
- **`order: 2`** breaks a tie between posts from the same day. Higher comes first.

| To get | Write |
| --- | --- |
| Highlight | `==the line that matters==` |
| Jargon with a hover meaning | `[[churn\|Customers who leave in a period.]]` |
| Jargon you use often | `[[churn]]`, once it's in `posts/glossary.json` |
| A link with its URL showing | paste the bare `https://…` |
| Link to a page on this site | `[Vietnam](/travel)` |
| Strikethrough | `~~friend~~ acquaintance` |
| Picture with a caption | `![what it shows](images/x.jpg "the caption")` |

### Writing on a picture

Put the picture in `posts/images/`, then:

    ```annotate
    image: images/hand.jpg
    alt: A thumbs up
    room: left 25
    note: 12,30 -> 45,20 | Data compression
    brace: 30-90,92 | not natural language
    ```

Numbers are percentages, across then down, of the whole figure including any `room`. `note` is where the words sit, then where the arrow points; leave out the arrow part for words alone. `room` adds blank space on a side to write in.

### Photos side by side

    ```photos
    images/a.webp | the caption | what the photo shows
    images/b.webp | the caption | what the photo shows | 85,50
    ```

The last part is optional: where in the photo the caption's line points.

### Other blocks

    ```note
    A quiet aside to the reader.
    ```

    ```video
    images/clip.mp4 | the caption | what happens in it
    ```

    ```things
    images/uses-x.webp | Name | what it's for | https://optional-link
    ```

    ```trips
    2026 | Japan | November
    ```

A clip needs a still with the same name ending in `.webp`. The links at the top of every page are `pages` in `build.mjs`.

## Commands

    npm install
    npm run new "A title"    # starts a draft
    npm run dev              # preview with drafts at localhost:4000
    npm run build            # writes the site to dist/

## Publishing

`.github/workflows/publish.yml` publishes every push to `main` through GitHub Pages. Turn it on once under Settings → Pages → Source: GitHub Actions, then set the custom domain there.

## Visitors

Cloudflare Web Analytics, without cookies: dash.cloudflare.com → Web Analytics. `SITE.analytics` in `build.mjs` holds its public token. Local previews aren't counted.

## Changing things

About page: `posts/about.md`. Name, home page line, socials and emails: `SITE` at the top of `build.mjs`. Colours and type: the top of `site/blog.css`.
