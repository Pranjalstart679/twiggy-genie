FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/

RUN npm install --workspace=@twiggy/shared --workspace=@twiggy/server

COPY packages/shared packages/shared
COPY apps/server apps/server
COPY twiggy_genie_v1 twiggy_genie_v1

RUN npm run build --workspace=@twiggy/shared && npm run build --workspace=@twiggy/server

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/apps/server ./apps/server
COPY --from=builder /app/twiggy_genie_v1 ./twiggy_genie_v1

EXPOSE 4000
CMD ["node", "apps/server/dist/index.js"]
