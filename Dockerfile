FROM node:20-alpine

WORKDIR /app

COPY package*.json ./

RUN npm install --production

COPY . .

# Python + HarfBuzz for the Engine Inspector render tool (soft-fail: only that tool needs it)
RUN apk add --no-cache python3 py3-pip && (pip install --no-cache-dir --break-system-packages uharfbuzz freetype-py pillow || echo 'engine inspector deps skipped')

# SEO pages (dist/): a failed build fails the image on purpose
RUN apk add --no-cache font-dejavu && npm run build

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["npm","start"]
