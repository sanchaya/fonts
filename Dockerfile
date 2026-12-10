FROM node:20-alpine

WORKDIR /app

COPY package*.json ./

RUN npm install --production

COPY . .

# SEO pages (dist/). Soft-fail: the app runs fine without them.
RUN apk add --no-cache font-dejavu && (npm run build || echo 'SEO build skipped')

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["npm","start"]
