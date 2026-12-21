export const REPAIR_STATUS: Record<string, string> = {
  reported: 'Reported',
  quoting: 'Manager is getting a quote',
  awaiting_approval: 'Waiting for the owner',
  approved: 'Approved, booking the work',
  declined: 'Not going ahead',
  in_progress: 'Being fixed',
  done: 'Fixed',
  cancelled: 'Cancelled',
};
