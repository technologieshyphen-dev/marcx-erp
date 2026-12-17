import { useCallback } from 'react';
import { useStore } from '../store.jsx';
import { REQUESTS, isApprover, requestChange } from './approvals.js';

/**
 * Runs an edit / void of a money record. Admins: applied now (logged).
 * Everyone else: a change request waits in Approvals until Hawas or Rifan approves it.
 * Returns true when it was applied or sent.
 */
export function useChange() {
  const { act, user } = useStore();
  return useCallback(
    (action, args, { ref, summary, okMessage } = {}) => {
      const spec = REQUESTS[action];
      if (isApprover(user)) {
        return act((s) => spec.run(s, { ...args, approvedBy: user.name }), { action: spec.label, ref, detail: args.reason || summary || '' }, okMessage || 'Saved');
      }
      return act(
        (s) => requestChange(s, { action, args, ref, summary }, user),
        { action: `Asked for approval · ${spec.label}`, ref, detail: args.reason || '' },
        'Sent for approval — Hawas or Rifan must approve it'
      );
    },
    [act, user]
  );
}

export const useIsApprover = () => isApprover(useStore().user);
