import { createServer } from 'vite'
import { startServer } from './index.js'

process.env.PBC_GUIDED_SANDBOX = '1'
const web = await createServer({ server: { host: '127.0.0.1', strictPort: true } })
await startServer()
await web.listen()
web.printUrls()
