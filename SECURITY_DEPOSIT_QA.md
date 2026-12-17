# Rental security deposit QA

Use a test database and sign in as staff or admin. Prepare a ready rental for recording deposits, and active or overdue rentals for return scenarios. Record handover photos before pickup so you can enter damage penalties during the return inspection.

## Record and edit deposits

- [ ] Open a ready rental with no deposit. Choose **Set deposit**, enter ₱500 cash, and save. Confirm the status is **Held** and the form has no status selector.
- [ ] Edit the unused cash amount. Use **Add deposit** to record a government ID such as a Driver’s License. Confirm its recorded description and **Held** status appear on the rental.
- [ ] Check that Type, Amount, and Status line up across deposits at desktop and phone widths. Confirm **Edit deposit** disappears for deposits that have been applied or returned.

## Confirm physical returns

Open **Mark as returned**, complete the garment inspection, then select **Review return**. Where a confirmation is required, try to proceed before checking it.

| Scenario | Expected result |
| --- | --- |
| ₱500 cash and no penalty | Confirm ₱500 was returned. The deposit becomes **Returned**. |
| ₱500 cash and ₱300 damage penalty | Confirm ₱200 was returned. The deposit becomes **Returned** and the damage record reflects the ₱300 deduction. |
| ₱500 cash and ₱500 damage penalty | No cash confirmation appears. The deposit becomes **Applied**. |
| Driver’s License only | The dialog shows the recorded description and requires an ID-return confirmation. |
| Cash and a Driver’s License | The same dialog lists both deposits and requires each applicable confirmation. |
| Multiple cash deposits | The earliest recorded cash is applied first. Confirm each remaining cash amount individually. |

## API and regression checks

- [ ] As a customer, attempt to set a deposit. As staff, attempt to edit a deposit using an ID from another rental. Both requests should be denied.
- [ ] Submit missing, repeated, or unrelated deposit confirmations. Try to bypass inspection through the general status endpoint for a rental with an ID in custody. The rental should stay open.
- [ ] Edit a deposit from another session after loading the return dialog. The stale return request should require a refresh and a new review.
- [ ] Repeat a successful return request. Confirm the duplicate is rejected and stock, cash deductions, and damage records are recorded once.
- [ ] Simulate a failed inventory update in the test database. Confirm the rental stays open and deposits stay held. Fix the inventory and resume the saved return.
- [ ] Return a legacy rental whose only deposit is marked **Pending**. Confirm the return completes, the legacy record is retained, and no return confirmation is requested for that deposit.
- [ ] Complete a normal purchase and a purchase exchange. Check fulfillment, payment, and inventory behavior.
