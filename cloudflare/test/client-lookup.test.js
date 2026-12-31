import test from 'node:test';
import assert from 'node:assert/strict';
import { clientLookupOptions, clientLookupValues } from '../../public/client-lookup.js';
import { policyPrefixWords } from '../src/portfolio.js';

test('policy number prefixes include partial and complete numbers', () => {
  assert.deepEqual(policyPrefixWords('12345'), ['12', '123', '1234', '12345']);
});

test('suggestions distinguish matching policies for a client', () => {
  const clients = [{ id: 'c1', clientName: 'A Kumar', policies: [
    { policyNumber: '123456789' }, { policyNumber: '987654321' }
  ] }];
  const options = clientLookupOptions(clients, '987');
  assert.equal(options.length, 1);
  assert.equal(options[0].policy.policyNumber, '987654321');
  assert.equal(clientLookupOptions(clients, 'Kumar').length, 2);
});

test('selection fills saved client and policy values without mixing policies', () => {
  const values = clientLookupValues({ clientName: 'A Kumar', phone: '123', email: 'a@example.com' },
    { policyNumber: '123456789', premiumAmount: '6125', frequency: 'Yearly', dueDate: '2027-01-10' });
  assert.equal(values.phone, '123');
  assert.equal(values.frequency, 'Yearly');
  assert.equal(values.dueDate, '2027-01-10');
  assert.equal(values.planTerm, '');
});
