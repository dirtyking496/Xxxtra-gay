FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production CHAT_DB_PATH=/data/chat.db
COPY package.json xxxtra-chat-server.cjs ./
RUN mkdir -p /data
CMD ["node", "xxxtra-chat-server.cjs"]
