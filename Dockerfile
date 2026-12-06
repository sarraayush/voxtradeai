FROM node:22-slim

WORKDIR /app

# Install all dependencies before setting NODE_ENV=production so tsx and build tools are available
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080
ENV HOSTNAME=0.0.0.0

EXPOSE 8080

CMD ["npm", "run", "start"]
