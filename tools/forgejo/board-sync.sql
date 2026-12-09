-- Keeps the Forgejo board "Team Tanky" (repo mycreativity/team-tanky) in step with the issues.
-- Forgejo has no API for project boards, so this runs in its database, every 5 minutes from cron on jarvis:
--   docker exec -i postgres psql -U forgejo -d forgejo -q -v ON_ERROR_STOP=1 < board-sync.sql
-- Rules:
--   * every issue (not pull requests) is on the board;
--   * column from the issue: closed -> Done; label "status: in progress" or "status: review" -> In Progress;
--     "status: queued" -> To Do; anything else -> Backlog;
--   * cards only move forward (Backlog < To Do < In Progress < Done), so a card the owner drags forward stays;
--     the one move back: a reopened issue leaves Done.
BEGIN;
CREATE TEMP TABLE cols ON COMMIT DROP AS
  SELECT b.id AS board_id, b.project_id, b.title,
         CASE b.title WHEN 'Backlog' THEN 0 WHEN 'To Do' THEN 1 WHEN 'In Progress' THEN 2 WHEN 'Done' THEN 3 END AS rank
  FROM project p JOIN project_board b ON b.project_id = p.id
  JOIN repository r ON r.id = p.repo_id JOIN "user" o ON o.id = r.owner_id
  WHERE p.title = 'Team Tanky' AND r.lower_name = 'team-tanky' AND o.lower_name = 'mycreativity'
    AND b.title IN ('Backlog', 'To Do', 'In Progress', 'Done');
CREATE TEMP TABLE want ON COMMIT DROP AS
  SELECT i.id AS issue_id, i."index" AS num, i.is_closed,
         CASE WHEN i.is_closed THEN 3
              WHEN EXISTS (SELECT 1 FROM issue_label il JOIN label l ON l.id = il.label_id
                           WHERE il.issue_id = i.id AND l.name IN ('status: in progress', 'status: review')) THEN 2
              WHEN EXISTS (SELECT 1 FROM issue_label il JOIN label l ON l.id = il.label_id
                           WHERE il.issue_id = i.id AND l.name = 'status: queued') THEN 1
              ELSE 0 END AS rank
  FROM issue i JOIN (SELECT DISTINCT project_id FROM cols) p ON true
  WHERE i.repo_id = (SELECT repo_id FROM project WHERE id = p.project_id) AND NOT i.is_pull;
-- add missing cards
INSERT INTO project_issue (issue_id, project_id, project_board_id, sorting)
  SELECT w.issue_id, c.project_id, c.board_id, w.num
  FROM want w JOIN cols c ON c.rank = w.rank
  WHERE NOT EXISTS (SELECT 1 FROM project_issue pi WHERE pi.issue_id = w.issue_id AND pi.project_id = c.project_id);
-- move forward, or out of Done when reopened
UPDATE project_issue pi SET project_board_id = c.board_id
  FROM want w, cols c, cols cur
  WHERE pi.issue_id = w.issue_id AND c.rank = w.rank AND c.project_id = pi.project_id
    AND cur.board_id = pi.project_board_id
    AND (w.rank > cur.rank OR (cur.rank = 3 AND NOT w.is_closed));
COMMIT;
