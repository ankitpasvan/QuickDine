# QuickDine backend — Node.js + Express
FROM node:22-alpine
WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .
RUN mkdir -p uploads

EXPOSE 5000
CMD ["node", "server.js"]
