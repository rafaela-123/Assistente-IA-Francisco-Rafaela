# Imagem endurecida de produção da Olura (Node.js 22 Alpine · Non-Root)
FROM node:22-alpine

ENV NODE_ENV=production \
    APP_ENV=production \
    OLURA_HOST=0.0.0.0 \
    PORT=3030 \
    OLURA_DATA_DIR=/app/data

WORKDIR /app

# Copiar apenas arquivos de runtime necessários (zero dependências externas)
COPY --chown=node:node package.json ./
COPY --chown=node:node app ./app
COPY --chown=node:node docs/prototipo ./docs/prototipo
COPY --chown=node:node docs/apresentacao ./docs/apresentacao

RUN mkdir -p /app/data && chown -R node:node /app/data

USER node

EXPOSE 3030

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "const p = process.env.OLURA_PORT || process.env.PORT || 3030; fetch('http://127.0.0.1:' + p + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "app/server.mjs"]
