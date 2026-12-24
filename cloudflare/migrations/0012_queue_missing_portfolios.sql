-- Older reports can predate automatic portfolio imports.
INSERT OR IGNORE INTO portfolio_imports(agent_id,message_id,dispatch_id)
SELECT r.email,r.message_id,lower(hex(randomblob(16)))
FROM gmail_reports r JOIN agents a ON a.id=r.email
WHERE NOT EXISTS (
  SELECT 1 FROM portfolio_imports p WHERE p.agent_id=r.email AND p.message_id=r.message_id
);
