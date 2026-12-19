# LOVERS GH Financial Reporting — owner guide

This report uses real payment rows and keeps currencies separate. It is deliberately conservative: a profile, active subscription, ticket, campaign or withdrawal request is not automatically proof that LOVERS GH has earned money.

## What the figures mean

- **Confirmed payments:** rows explicitly marked as paid/successful/completed by the payment record. This is recorded gross collection, not net profit.
- **Pending payments:** payment attempts awaiting confirmation. They are not counted as collected income.
- **Failed payments:** failed, abandoned or cancelled attempts. They are not income.
- **Fully refunded:** payment rows marked refunded or reversed.
- **Partially refunded:** only shown as an amount when the database stores a separate partial refund amount. Otherwise the page shows the number of partly refunded records and says the amount is not recorded.
- **LOVERS GH fee / commission:** shown only when the payment row has a clearly named platform-fee or commission field. This is evidence of a recorded platform charge, not a full profit calculation.
- **Provider processing fee:** shown only when the payment row has a clearly named transaction/provider-processing fee field. It is separate from the platform commission.
- **Unclassified fee:** a generic fee field whose meaning is unclear. It is displayed separately and is not counted as platform earnings or provider cost.

## Revenue sources

### Premium subscriptions

`subscription_payments` is used for money collected. `user_subscriptions` is used for subscription status (active, expired, etc.). Active status is not proof of payment. Subscription rows are linked to readable member and plan names where the permission-protected lookups are available.

### Events and ticketing

Ticket payments can include money owed to event organisers. Gross ticket money must not automatically be treated as LOVERS GH income. A separately recorded platform commission is the basis for reporting the platform's event fee. Pending, held and approved organiser withdrawals are obligations/review states, not revenue. An approved withdrawal is not a completed payout. The report counts a payout as paid only when a completed status and a transfer reference are both stored.

### Business advertising

Business advertising revenue is reported only when a relevant payment/advertising ledger contains both a recognised amount and explicit payment status. A business profile, campaign or ad placement alone is not proof that a payment was collected. If no suitable ledger exists, the report says **Not currently tracked**.

### Other revenue

Other revenue remains **Not currently tracked** until the project has a verified payment source and the business rules for that income are identified.

## Currency and dates

Values are grouped by currency and payment provider. GHS, USD, GBP and other currencies are never added together. If a source has no recognised date column, the page explains that the selected date filter could not be applied to that source. Amounts stored in minor units or pesewas are converted using the stored currency or the known GHS pesewas unit.

## Limits

- The financial migration is read-only. It does not create payments, refund customers, change prices or transfer organiser money.
- It does not infer profit from active subscription counts or ticket records.
- It cannot show a revenue source that the project does not record.
- It cannot calculate full business profit without complete refunds, disputes, taxes, provider fees, platform operating costs and payout reconciliation.
- The package's payment-verification action is limited to matching existing pending Paystack subscription payments. It is not a refund tool.
