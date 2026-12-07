-- Payment accounts shown on the student fee and registration payment forms
CREATE TABLE "PaymentAccount" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'bank',
    "color" TEXT NOT NULL DEFAULT '#7B2C8F',
    "logo" TEXT,
    "accountName" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'Active',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentAccount_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PaymentAccount_status_sortOrder_idx" ON "PaymentAccount"("status", "sortOrder");

-- Starting list: the four methods the student payment form already offered.
-- CBE and telebirr numbers come from the existing settings/onboarding text;
-- Awash and Cooperative have no number yet (the Finance Office fills them in).
INSERT INTO "PaymentAccount" ("id","name","shortName","type","color","logo","accountName","accountNumber","status","sortOrder","updatedAt") VALUES
  ('pa-cbe',      'Commercial Bank of Ethiopia (CBE)', 'CBE',      'bank',   '#7B2C8F', NULL, 'Harmony College PLC', '1000188992001', 'Active', 1, CURRENT_TIMESTAMP),
  ('pa-awash',    'Awash Bank',                        'Awash',    'bank',   '#F18A1F', NULL, 'Harmony College PLC', '',              'Active', 2, CURRENT_TIMESTAMP),
  ('pa-coop',     'Cooperative Bank',                  'Coop',     'bank',   '#00A0DF', NULL, 'Harmony College PLC', '',              'Active', 3, CURRENT_TIMESTAMP),
  ('pa-telebirr', 'Telebirr',                          'telebirr', 'mobile', '#0B7BC1', NULL, 'Harmony College PLC', '0911 234 567',  'Active', 4, CURRENT_TIMESTAMP);
