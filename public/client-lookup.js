export function clientLookupOptions(clients, query) {
  const q = String(query || '').trim().toLowerCase();
  const policyQuery = /^\d+$/.test(q);
  return clients.flatMap(client => {
    const policies = client.policies || [];
    const matches = policyQuery ? policies.filter(p => String(p.policyNumber || '').toLowerCase().startsWith(q)) : policies;
    const selected = matches.length ? matches : policies;
    return (selected.length ? selected : [null]).map(policy => ({ client, policy }));
  }).slice(0, 8);
}

export function clientLookupValues(client, policy) {
  const values = {};
  for (const key of ['clientName', 'clientId', 'phone', 'email']) values[key] = client?.[key] ?? '';
  for (const key of ['policyNumber', 'planName', 'planTerm', 'premiumAmount', 'frequency', 'dueDate',
    'dueMonth', 'commencementDate', 'maturityDate', 'sumAssured', 'status']) values[key] = policy?.[key] ?? '';
  return values;
}
