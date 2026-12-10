#!/bin/bash
# ============================================================
# deploy.sh — Maternity Ward Production Deploy
# VPS da ishlatish: bash deploy.sh
# ============================================================

set -e  # Har qanday xatoda to'xtasin

# BuildKit'ni yoqish — cache mount (npm ci uchun) va umuman
# tezroq, parallel build shu orqali ishlaydi
export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1

BACKEND_DIR="/home/maternit-backend/maternity-ward-backend"
FRONTEND_DIR="/home/maternit-backend/maternity-ward-frontend"
COMPOSE_FILE="$BACKEND_DIR/docker-compose.production.yml"

# Ranglar
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log()     { echo -e "${BLUE}[INFO]${NC} $1"; }
success() { echo -e "${GREEN}[OK]${NC} $1"; }
warn()    { echo -e "${YELLOW}[WARN]${NC} $1"; }
error()   { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }
# Deploy qaysi papkadan chaqirilishidan qat'i nazar, Compose doim backend
# repo va uning yagona production .env.prod faylidan foydalanadi.
compose() {
    docker compose \
        --project-directory "$BACKEND_DIR" \
        -f "$COMPOSE_FILE" \
        --env-file "$BACKEND_DIR/.env.prod" \
        "$@"
}

# Ishlayotgan application image'larini deploydan oldin eslab qolamiz. Yangi
# container health check'dan o'tmasa, shu immutable image ID'lar bilan avtomatik
# rollback qilinadi. Postgres/Redis/Nginx bu jarayonda tegilmaydi.
capture_running_image() {
    local service="$1"
    local container_id
    container_id=$(compose ps -q "$service" 2>/dev/null || true)
    if [ -n "$container_id" ]; then
        docker inspect --format '{{.Image}}|{{.Config.Image}}' "$container_id"
    fi
}

rollback_applications() {
    set +e
    warn "Application rollback boshlandi..."

    local rollback_services=()
    if [ "$BACKEND_UPDATED" = true ] && [ -n "$OLD_BACKEND_IMAGE_ID" ] && [ -n "$OLD_BACKEND_IMAGE_REF" ]; then
        docker image tag "$OLD_BACKEND_IMAGE_ID" "$OLD_BACKEND_IMAGE_REF"
        rollback_services+=(backend)
    fi
    if [ "$FRONTEND_UPDATED" = true ] && [ -n "$OLD_FRONTEND_IMAGE_ID" ] && [ -n "$OLD_FRONTEND_IMAGE_REF" ]; then
        docker image tag "$OLD_FRONTEND_IMAGE_ID" "$OLD_FRONTEND_IMAGE_REF"
        rollback_services+=(frontend)
    fi

    if [ ${#rollback_services[@]} -eq 0 ]; then
        warn "Rollback uchun oldingi application image topilmadi."
        set -e
        return 1
    fi

    compose up -d --no-deps --force-recreate "${rollback_services[@]}"

    local rollback_healthy=false
    local backend_ok=false
    local frontend_ok=false
    for i in $(seq 1 12); do
        if compose exec -T backend wget -qO- http://localhost:5001/api/v1/health 2>/dev/null | grep -q '"status":"ok"'; then
            backend_ok=true
        fi
        if [ "$FRONTEND_UPDATED" = false ] || compose exec -T frontend wget -qO- http://localhost:5000/login >/dev/null 2>&1; then
            frontend_ok=true
        fi
        if [ "$backend_ok" = true ] && [ "$frontend_ok" = true ]; then
            rollback_healthy=true
            break
        fi
        sleep 5
    done

    if [ "$rollback_healthy" = true ]; then
        success "Rollback yakunlandi: oldingi application yana healthy."
        set -e
        return 0
    fi

    warn "Rollback containeri ham health check'dan o'tmadi — zudlik bilan loglarni tekshiring."
    compose logs --tail=100 backend
    set -e
    return 1
}

echo ""
echo "🏥 =============================================="
echo "   Maternity Ward — Production Deploy"
echo "================================================"
echo ""

# ── 1. .env.prod tekshirish ──────────────────────────────────
log "1. .env.prod tekshirilmoqda..."
if [ ! -f "$BACKEND_DIR/.env.prod" ]; then
    error ".env.prod topilmadi! $BACKEND_DIR/.env.prod yarating."
fi

# Muhim env varlarni tekshirish
required_vars=("POSTGRES_PASSWORD" "JWT_SECRET" "TOTP_ENC_KEY" "FRONTEND_URL" "NEXT_PUBLIC_API_URL")
for var in "${required_vars[@]}"; do
    value=$(grep "^$var=" "$BACKEND_DIR/.env.prod" | cut -d '=' -f2-)
    if [ -z "$value" ] || [[ "$value" == *"REPLACE"* ]] || [[ "$value" == *"YOUR_"* ]]; then
        error "$var .env.prod da bo'sh yoki to'ldirilmagan!"
    fi
done
success ".env.prod tekshirildi"

# ── 2. Repo update ───────────────────────────────────────────
log "2. Kod yangilanmoqda..."
cd "$BACKEND_DIR"
git fetch origin main
git reset --hard origin/main
cd "$FRONTEND_DIR"
git fetch origin main
git reset --hard origin/main
# PostHog error tracking relizi: source map'lar shu commit'ga biriktiriladi
export FRONTEND_GIT_SHA="$(git rev-parse HEAD)"
# Compose fayli va yagona production .env.prod backend repo ichida.
# Frontend yangilangach shu yerga qaytmasak Docker Compose frontend papkasidan
# .env.prod qidiradi va build boshlanishidan oldin to'xtaydi.
cd "$BACKEND_DIR"
success "Kod yangilandi"

# nginx.conf bitta fayl sifatida bind-mount qilingan. `git reset` faylni yangi
# inode bilan yozadi, container esa eski inode'ni ko'rishda davom etadi — shu
# sabab `nginx -s reload` ESKI konfiguratsiyani qayta yuklaydi. Shuning uchun
# host va container nusxasini solishtiramiz: farq bo'lsa yangi fayl vaqtinchalik
# container'da (xuddi shu tarmoqda) tekshiriladi va 9-qadamda nginx qayta yaratiladi.
log "2.1. Nginx konfiguratsiyasi tekshirilmoqda..."
if [ -z "$(compose ps -q nginx 2>/dev/null)" ]; then
    error "Nginx container ishlamayapti; deploy xavfsiz davom eta olmaydi."
fi
HOST_NGINX_SUM=$(sha256sum nginx/nginx.conf | cut -d' ' -f1)
LIVE_NGINX_SUM=$(compose exec -T nginx sha256sum /etc/nginx/nginx.conf 2>/dev/null | cut -d' ' -f1)
NGINX_CONF_CHANGED=false
if [ "$HOST_NGINX_SUM" != "$LIVE_NGINX_SUM" ]; then
    NGINX_CONF_CHANGED=true
    if ! compose run --rm --no-deps -T nginx nginx -t; then
        error "Yangi nginx.conf da xato bor. Eski Nginx ishlashda davom etadi."
    fi
elif ! compose exec -T nginx nginx -t; then
    error "Nginx konfiguratsiyasida xato bor. Eski workerlar ishlashda davom etadi."
fi
success "Nginx konfiguratsiyasi to'g'ri"

# Build mavjud taglarni yangilashidan oldin ayni paytda productionda ishlayotgan
# image ID va nomlarini saqlab qolamiz.
OLD_BACKEND_IMAGE=$(capture_running_image backend)
OLD_BACKEND_IMAGE_ID=${OLD_BACKEND_IMAGE%%|*}
OLD_BACKEND_IMAGE_REF=${OLD_BACKEND_IMAGE#*|}
OLD_FRONTEND_IMAGE=$(capture_running_image frontend)
OLD_FRONTEND_IMAGE_ID=${OLD_FRONTEND_IMAGE%%|*}
OLD_FRONTEND_IMAGE_REF=${OLD_FRONTEND_IMAGE#*|}
BACKEND_UPDATED=false
FRONTEND_UPDATED=false

# ── 3. Build (ishlayotgan servislar TO'XTATILMAYDI) ───────────
# DIQQAT: --no-cache olib tashlandi. Kod git reset --hard bilan
# allaqachon yangilangan (2-qadam), shuning uchun Docker layer
# cache "eski kod" muammosini keltirib chiqarmaydi — u fayllar
# haqiqatan o'zgarganini avtomatik aniqlaydi va faqat kerakli
# qatlamlarni qayta quradi. --no-cache har safar HAMMA narsani
# (shu jumladan npm ci'ni ham) noldan bajarishga majburlar edi.
log "3. Docker image build qilinmoqda (production ishlashda davom etadi)..."
compose build
success "Build tugadi"

# ── 4. Database migratsiyasi (yangi image bilan, app almashtirishdan oldin) ──
# Dockerfile startup ichida migrate qilmaydi: bu parallel replica race'ini
# va noto'g'ri image sabab deploydagi outage'ni oldini oladi.
# Migratsiyadan OLDIN lokal backup: migratsiya yarim yo'lda yiqilsa yoki
# ma'lumotni noto'g'ri o'zgartirsa, tiklash nuqtasi bo'lsin. Backup olinmasa
# migratsiya boshlanmaydi (SKIP_PRE_MIGRATE_BACKUP=1 — ongli ravishda o'tkazish).
if [ "${SKIP_PRE_MIGRATE_BACKUP:-0}" != "1" ]; then
    log "4a. Migratsiyadan oldin database backup olinmoqda..."
    PG_USER=$(grep "^POSTGRES_USER=" "$BACKEND_DIR/.env.prod" | cut -d '=' -f2- | tr -d '"')
    PG_DB=$(grep "^POSTGRES_DB=" "$BACKEND_DIR/.env.prod" | cut -d '=' -f2- | tr -d '"')
    PG_USER=${PG_USER:-maternity_user}
    PG_DB=${PG_DB:-maternity_ward_db}
    PRE_DIR="$BACKEND_DIR/backups/pre-deploy"
    mkdir -p "$PRE_DIR"
    PRE_FILE="$PRE_DIR/pre_migrate_$(date +%Y-%m-%d_%H-%M-%S).sql.gz"
    set +e
    docker exec maternity_postgres pg_dump -U "$PG_USER" "$PG_DB" | gzip > "$PRE_FILE"
    DUMP_STATUS=${PIPESTATUS[0]}
    set -e
    if [ "$DUMP_STATUS" -ne 0 ] || [ ! -s "$PRE_FILE" ] || ! gzip -t "$PRE_FILE"; then
        rm -f "$PRE_FILE"
        error "Backup olinmadi — migratsiya boshlanmadi (production eski versiyada ishlayapti)."
    fi
    success "Backup: $PRE_FILE ($(du -h "$PRE_FILE" | cut -f1))"
    # Faqat oxirgi 5 ta deploy-oldi backup saqlanadi
    ls -1t "$PRE_DIR"/pre_migrate_*.sql.gz 2>/dev/null | tail -n +6 | xargs -r rm -f
fi

log "4. Database migratsiyasi tekshirilmoqda..."
compose run --rm --no-deps backend npx prisma migrate deploy
success "Migratsiya bajarildi"

# ── 5. Face-match readiness ───────────────────────────────────
# Yangi InsightFace image'ni backenddan OLDIN tayyorlaymiz. Terminal webhook
# eski healthy backendga kelishda davom etadi; yangi backend faqat model ready
# bo'lgandan keyin almashtiriladi.
log "5. Face-match modeli tayyorlanmoqda..."
compose up -d --no-deps --force-recreate face-match

FACE_MATCH_READY=false
for i in $(seq 1 18); do
    if compose exec -T face-match python -c "import json, urllib.request; assert json.load(urllib.request.urlopen('http://localhost:8000/health'))['status'] == 'ready'" 2>/dev/null; then
        success "Face-match modeli tayyor (health: ready)"
        FACE_MATCH_READY=true
        break
    fi
    log "Face-match modeli yuklanmoqda... ($i/18)"
    sleep 5
done
if [ "$FACE_MATCH_READY" = false ]; then
    warn "Face-match ready bo'lmadi — loglarni tekshiring:"
    compose logs --tail=100 face-match
    error "Face-match modeli tayyor bo'lmagani uchun backend almashtirilmadi. Eski backend va terminal webhooklar ishlashda davom etadi."
fi

# ── 6. Application containerlarini yangilash ──────────────────
# Backend rolling usulda: yangi replica healthy bo'lmaguncha eski backend
# ishlashda davom etadi. Frontend esa faqat image o'zgarganda recreate qilinadi.
# postgres/redis/nginx ishlashda qoladi; global `down` QILINMAYDI.
log "6. Backend rolling deploy va frontend yangilanishi boshlanmoqda..."
APP_SERVICES=()

# Faqat image'i haqiqatan o'zgargan servisni recreate qilamiz. Masalan faqat
# frontend o'zgarsa, ishlab turgan backend va terminal webhook oqimi uzilmaydi.
if [ -z "$OLD_BACKEND_IMAGE_ID" ] || [ "$(docker image inspect --format '{{.Id}}' "$OLD_BACKEND_IMAGE_REF")" != "$OLD_BACKEND_IMAGE_ID" ]; then
    bash "$BACKEND_DIR/scripts/rolling-backend-deploy.sh" \
        "$BACKEND_DIR" "$COMPOSE_FILE" "$BACKEND_DIR/.env.prod"
    success "Backend uzilishsiz yangilandi"
fi
if [ -z "$OLD_FRONTEND_IMAGE_ID" ] || [ "$(docker image inspect --format '{{.Id}}' "$OLD_FRONTEND_IMAGE_REF")" != "$OLD_FRONTEND_IMAGE_ID" ]; then
    APP_SERVICES+=(frontend)
    FRONTEND_UPDATED=true
fi

if [ ${#APP_SERVICES[@]} -gt 0 ]; then
    compose up -d --no-deps --force-recreate "${APP_SERVICES[@]}"
    success "Yangilangan frontend containeri ishga tushirildi"
else
    success "Frontend image o'zgarmagan — container recreate qilinmadi"
fi

# ── 7. Health check ──────────────────────────────────────────
log "7. Backend health check kutilmoqda..."

MAX_TRIES=10
HEALTHY=false
for i in $(seq 1 $MAX_TRIES); do
    if compose exec -T backend wget -qO- http://localhost:5001/api/v1/health 2>/dev/null | grep -q '"status":"ok"'; then
        success "Backend ishlamoqda (health: OK)"
        HEALTHY=true
        break
    fi
    if [ $i -eq $MAX_TRIES ]; then
        warn "Health check muvaffaqiyatsiz — loglarni tekshiring:"
        compose logs --tail=50 backend
    fi
    log "Kutilmoqda... ($i/$MAX_TRIES)"
    sleep 10
done
if [ "$HEALTHY" = false ]; then
    rollback_applications || true
    error "Yangi backend health check'dan o'tmadi. Avtomatik rollback bajarildi; yuqoridagi natijani tekshiring."
fi

log "8. Frontend health check kutilmoqda..."
FRONTEND_HEALTHY=false
for i in $(seq 1 10); do
    if compose exec -T frontend wget -qO- http://localhost:5000/login >/dev/null 2>&1; then
        success "Frontend ishlamoqda (login: OK)"
        FRONTEND_HEALTHY=true
        break
    fi
    log "Frontend kutilmoqda... ($i/10)"
    sleep 5
done
if [ "$FRONTEND_HEALTHY" = false ]; then
    compose logs --tail=50 frontend
    rollback_applications || true
    error "Yangi frontend health check'dan o'tmadi. Avtomatik rollback bajarildi; yuqoridagi natijani tekshiring."
fi

# ── 8b. MediaMTX ─────────────────────────────────────────────
# Kamera relay'ining sozlamasi (masalan backend orqali auth) o'zgargan bo'lsa
# qayta yaratiladi; o'zgarmagan bo'lsa `up -d` hech narsa qilmaydi. Backend
# tayyor bo'lgandan keyin — MediaMTX har bir oqimni backend'dan so'raydi.
# Agent'lar uzilgan zahoti 5 soniyada qayta ulanadi.
log "8b. MediaMTX sozlamasi tekshirilmoqda..."
compose up -d --no-deps mediamtx
success "MediaMTX yangilandi"

# ── 9. Nginx reload ──────────────────────────────────────────
# Konfiguratsiya o'zgarmagan bo'lsa — graceful reload (ulanishlar uzilmaydi).
# O'zgargan bo'lsa container qayta yaratiladi (yangi inode'ni ko'rishi uchun):
# 1-2 soniyalik uzilish, konfiguratsiya 2.1-qadamda allaqachon tekshirilgan.
if [ "$NGINX_CONF_CHANGED" = true ]; then
    log "9. nginx.conf o'zgargan — Nginx qayta yaratilmoqda..."
    compose up -d --no-deps --force-recreate nginx
    success "Nginx yangi konfiguratsiya bilan qayta yaratildi"
else
    log "9. Nginx konfiguratsiyasi uzilishsiz yangilanmoqda..."
    compose exec -T nginx nginx -s reload
    success "Nginx graceful reload qilindi"
fi

# ── 10. Status ───────────────────────────────────────────────
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
compose ps
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
success "Deploy muvaffaqiyatli yakunlandi! 🚀"

echo "🪐Log ko'rish: docker compose --project-directory $BACKEND_DIR -f $COMPOSE_FILE --env-file $BACKEND_DIR/.env.prod logs -f --tail=200 backend"
