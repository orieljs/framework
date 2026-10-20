// The array store unless a test asks for redis (database.redis.cache, below).
export default { default: process.env.SHUTDOWN_CACHE ?? 'array' }
