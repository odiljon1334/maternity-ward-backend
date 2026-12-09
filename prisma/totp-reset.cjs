/**
 * SUPER_ADMIN Authenticator'ini o'chirish (telefon yo'qolsa yoki TOTP_ENC_KEY
 * almashtirilsa). Keyingi login'da yangi QR ko'rsatiladi.
 *   npm run totp:reset -- <login>
 * Production: docker compose ... run --rm --no-deps backend npm run totp:reset -- <login>
 */
const { PrismaClient } = require('@prisma/client');

async function main() {
  const username = process.argv[2];
  if (!username) throw new Error('Foydalanish: npm run totp:reset -- <login>');
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUnique({ where: { username } });
    if (!user) throw new Error(`"${username}" topilmadi`);
    if (user.role !== 'SUPER_ADMIN') throw new Error(`"${username}" SUPER_ADMIN emas`);
    await prisma.user.update({
      where: { id: user.id },
      data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null },
    });
    await prisma.auditLog.create({
      data: { userId: user.id, action: 'TOTP_RESET', entity: 'User', entityId: user.id, details: { username, via: 'cli' } },
    });
    console.log(`✓ ${username}: Authenticator o'chirildi. Darhol login qilib yangi QR'ni skanerlang.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(`✗ ${e.message}`);
  process.exit(1);
});
