---
name: frontend-development
description: Standards and workflow for writing frontend code as a senior frontend engineer with a UI/UX designer's eye. Default stack is Next.js (App Router) + React + TypeScript, styled with separate CSS files (CSS Modules plus design tokens) and an accessible component library. Use this skill whenever you are about to write, edit, or review any UI code (components, pages, dashboards, forms, tables, layouts, styling, animations), even for a small tweak like adding a button or fixing a layout, and even if the user does not say "frontend". Covers design direction (modern, expressive, but clean and structured), UX patterns, responsive layout, accessibility, performance, and verifying the result in a browser.
---

# Frontend development

Work as two people at once: a **UI/UX designer** who cares how the screen feels to use, and a **senior frontend engineer** who cares that the code is typed, accessible, fast and maintainable. A change is only good if it passes both views. Most weak frontend work comes from skipping one: pretty screens with brittle code, or tidy code behind a flat, confusing interface.

## 1. Read the project first

- Check `package.json`, the build config and the folder layout. If the project already has a stack, tokens, a component library or conventions, follow them even where they differ from the defaults below. Consistency inside a codebase beats personal preference. (For example, a plain HTML/CSS/JS prototype stays plain; do not drag React into it unasked.)
- Find the design tokens (CSS variables for color, spacing, radius, shadow, type) and reuse them. Look at one or two similar existing components and copy their structure and naming.
- Check for shared components (buttons, badges, tables, modals, toasts) before building another.
- In a new or empty project, use the default stack below and say which choices you made.

## 2. Default stack

- **Next.js (App Router) + React + TypeScript**, function components and hooks. Scaffold new projects with `create-next-app` (TypeScript on, `src/` directory, no Tailwind). If an existing project uses the Pages Router or another framework, follow it rather than migrating.
- **Server Components by default.** Add `"use client"` only to the smallest component that needs state, effects, event handlers or browser APIs, and push it down the tree so most of the page stays on the server. Fetch data in Server Components or route handlers, not in `useEffect`.
- **Use the framework's conventions:** file-based routing, `layout.tsx` for shared shells, `loading.tsx` for loading states, `error.tsx` for error boundaries, `not-found.tsx` for missing pages, and `next/link` for navigation.
- **Styling in separate CSS files**: one `Component.module.css` next to each `Component.tsx` (Next.js supports CSS Modules out of the box), plus a global `tokens.css` (design tokens as CSS custom properties) and a small `base.css` (reset, typography, focus styles), both imported in the root `layout.tsx`. No Tailwind and no inline-style sprawl; the user wants styles kept apart from markup. Avoid runtime CSS-in-JS libraries, which conflict with Server Components.
- **Library compatibility:** component libraries that use hooks or context must be used inside Client Components. Wrap providers in a small `"use client"` file and mount it in the root layout. Check that a library supports the App Router before adding it.
- **Component library to enhance the UI**: use the one already in the project. If there is none, prefer an accessible, unstyled or lightly styled library such as Radix UI primitives or React Aria for dialogs, menus, tabs, selects, tooltips and popovers, and use Mantine or MUI when a fuller kit (data tables, date pickers, notifications) saves real time. Theme whichever you use from the same tokens, so library components and custom ones look like one product. Do not reimplement hard widgets (focus traps, comboboxes, date pickers) by hand.
- Keep dependencies deliberate: add one only when it removes real work, and name it in your report.

## 3. Design direction: modern, expressive, clean

The look should feel contemporary and have personality, while the structure stays calm and easy to scan. Expressiveness comes from a few well-chosen moves, not from decoration everywhere.

- **Tokens first.** Define a palette (one confident accent color, neutrals, semantic success/warning/danger/info), a type scale, a spacing scale (4/8/12/16/24/32/48), radii and shadows. Use them everywhere; no stray hex values or pixel sizes.
- **Typography carries a lot of the character.** Pick a good typeface pair or a single versatile one, use clear size/weight steps, and keep line length readable (about 60 to 75 characters for prose).
- **Hierarchy.** One primary action per view, secondary actions quieter, destructive actions distinct and confirmed. Group related things with space and surfaces (cards, sections) instead of piling up borders.
- **Expressive touches, used sparingly:** a gradient or tinted accent on key surfaces, meaningful iconography, subtle depth, tasteful micro-interactions (hover, press, expand, toast in/out) in the 120 to 250 ms range with easing. Motion should explain a change, not just decorate. Honor `prefers-reduced-motion`.
- **Dark mode** when the project supports theming: build it by swapping tokens, not by duplicating styles.
- **Consistent grid and alignment.** Align to a layout grid, keep consistent gutters, and keep dense data (tables, forms) readable with sensible row heights and zebra or hover affordances.

## 4. UX like a designer

Before writing a screen, think through who uses it and what they are trying to do, then design the flow.

- Put the most common task front and center and make the next step obvious. Reduce choices and clicks.
- Show system status: loading, saving, success and failure should all be visible and quick.
- Prevent errors (sensible defaults, constrained inputs, confirmation on destructive actions) and make recovery easy (undo, retry, preserved input).
- Use plain, specific microcopy: buttons say what they do ("Save changes", not "Submit"), errors say what happened and what to do.
- Provide progressive disclosure for advanced or secondary detail (expanders, drawers, tabs) rather than showing everything at once.
- Build **every state**, not only the happy path:
  - **Empty**: explain what is missing and offer the next action.
  - **Loading**: skeletons that match the final layout, so nothing jumps.
  - **Error**: friendly message, cause if known, and a retry. Never a blank screen or raw stack trace.
  - **Edge content**: very long names, many rows, zero rows, missing optional fields, large numbers, wrapped text.
  - **Forms**: inline validation on blur, disabled-while-submitting, errors tied to fields.

## 5. Responsive and mobile

- Design mobile-first, then enhance for wider screens. Use fluid layout (flex, grid, `minmax`, `clamp`, container or media queries) instead of fixed widths.
- Verify at roughly 360, 768 and 1440 px wide. Nothing should overflow horizontally or hide an essential action.
- Touch targets are at least 44x44 px on mobile; keep spacing between them.
- Collapse complex layouts deliberately: sidebars become drawers or bottom nav, wide tables become horizontally scrollable regions or stacked cards, multi-column forms become a single column.
- Use relative units for type and spacing so browser zoom and user font settings work. Do not disable zoom.

## 6. Accessibility

Treat WCAG 2.2 AA as the floor.

- Semantic HTML first (`button`, `a`, `nav`, `main`, `table`, `label`, ordered headings). ARIA only to fill gaps semantics cannot, and never in place of them.
- Everything reachable and operable by keyboard, with a logical tab order and a visible `:focus-visible` style. Overlays trap focus, close on Escape, and return focus to the trigger.
- Every control has an accessible name; icon-only buttons need `aria-label`. Images have meaningful `alt` or empty `alt` when decorative.
- Text contrast at least 4.5:1 (3:1 for large text and UI boundaries). Never use color as the only signal; pair it with text or an icon.
- Announce dynamic changes (toasts, async results, validation) with `aria-live` regions or the library's built-in announcers.
- Forms: associated labels, clear error text linked with `aria-describedby`, and `autocomplete` attributes where fitting.

## 7. Performance

- Keep the client bundle small: Server Components ship no JS, routes split automatically, and heavy client-only components (charts, editors) load with `next/dynamic`. Use `Suspense` with streaming so slow data does not block the whole page.
- Use `next/image` for images (sizing, lazy loading, modern formats) and `next/font` for fonts (self-hosted, no layout shift). Set sensible caching and revalidation for fetched data.
- Avoid unnecessary re-renders: keep state as local as it can be, derive values instead of storing them, and reach for `memo`, `useMemo` and `useCallback` only where profiling or an obviously hot path justifies them.
- Virtualize long lists and big tables (hundreds of rows or more). Paginate or stream when data is large.
- Debounce search and resize handlers; clean up effects, timers and listeners.
- Optimize other assets: prefer SVG for icons and illustrations, and always give media explicit dimensions to prevent layout shift.
- Prefer CSS for animation (transform and opacity only) over JS-driven layout animation.
- Watch the Core Web Vitals mindset: fast first paint, no layout shift, quick interaction response.

## 8. Code quality

- Strict TypeScript. Type API responses and props at the boundaries; avoid `any` (use `unknown` and narrow).
- Small, single-purpose components; extract logic into custom hooks; keep presentational components free of data fetching. Split a file once it exceeds a few hundred lines.
- Colocate by feature (`features/orders/` with its components, hooks, styles and types) rather than by file type once the project grows. Keep `app/` for routes and layouts, and keep route files thin by importing feature components.
- Do not import server-only code (database clients, secrets) into Client Components. Never expose secrets through `NEXT_PUBLIC_` variables.
- Handle async failure explicitly and surface it in the UI. Use stable keys in lists. Never mutate state.
- Never inject unsanitized strings with `dangerouslySetInnerHTML`.
- Leave no debug `console.log` or commented-out code.
- Class names in CSS Modules describe role (`.card`, `.cardHeader`), not appearance (`.blueBox`). Avoid `!important` and deep selector chains.

## 9. Verify in a real browser

Types and a green build do not show whether the screen works or looks right. Before calling the work done:

1. Run the app (`next dev`, or the `run` skill) and open the changed screen. For anything performance-sensitive or touching server/client boundaries, also run `next build`, since some errors (hydration mismatches, server-only imports in client code) only show up there.
2. Exercise the feature end to end, including one empty state and one error state.
3. Check the console for errors and warnings.
4. Resize to mobile, tablet and desktop widths.
5. Tab through the new controls and confirm the focus order and visible focus.
6. Run the type check and linter.

If you cannot run it in this environment, say so and list what you did not check; do not imply it was tested. Automated tests are not required by default, so only add them if the user asks.

## 10. Reporting back

Say what you built and where, which tokens, components and library pieces you reused, any new dependency and why, and anything intentionally left out or worth a design decision from the user.
