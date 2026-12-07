# t39 admin publish

- Publish/history/explanations/validation/client sync as specified; see README `?admin` row.
- Page is at /admin (alias ?admin), API at /admin/api/rules; /admin/ redirects to /admin.
- Scroll bug root cause: style.css `html, body { overscroll-behavior: none }` blocked the mouse wheel on the admin page. The page now resets it and uses fixed panes that scroll on their own. Verified with a real wheel in Chrome (pane scrollTop 0 to 900).
- New layout: top bar, group sidebar with badges and search, field pane, history drawer. Screenshot: admin-1440.png (server with two published versions).
