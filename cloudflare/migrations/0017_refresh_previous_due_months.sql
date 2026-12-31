-- Revisit stored premium-due reports to recover prior reported due months.
INSERT INTO portfolio_imports(agent_id,message_id,dispatch_id)
  SELECT email,message_id,lower(hex(randomblob(16))) FROM gmail_reports
  WHERE report_type='Premium due list'
  ON CONFLICT(agent_id,message_id) DO UPDATE SET
    cursor=0,state='pending',lease_until=0,dispatched_at=0,
    dispatch_id=COALESCE(portfolio_imports.dispatch_id,excluded.dispatch_id),
    generation=portfolio_imports.generation+1;
