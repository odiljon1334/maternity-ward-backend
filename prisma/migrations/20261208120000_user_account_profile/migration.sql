-- "Mening hisobim": hisobga tegishli ism, telefon va navbar rasmi.
-- Xodim kartasi (Employee) va turniket rasmi (Employee.photoUrl) bunga bog'liq emas.
ALTER TABLE "User" ADD COLUMN "fullName" TEXT;
ALTER TABLE "User" ADD COLUMN "phone" TEXT;
ALTER TABLE "User" ADD COLUMN "avatarUrl" TEXT;
