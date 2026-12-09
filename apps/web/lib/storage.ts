import 'server-only'
import { randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const UPLOAD_CONTENT_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'model/gltf-binary',
])

export interface PresignedUpload {
  objectKey: string
  uploadUrl: string
  method: 'PUT'
  headers: { 'content-type': string }
  expiresIn: number
}

let cachedClient: S3Client | undefined

function requiredEnv(name: string) {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Missing required storage configuration: ${name}`)
  return value
}

function getStorageClient() {
  if (cachedClient) return cachedClient
  const endpoint = process.env.S3_ENDPOINT?.trim()
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim()
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim()
  if (Boolean(accessKeyId) !== Boolean(secretAccessKey)) {
    throw new Error('Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or use the AWS credential provider chain.')
  }
  cachedClient = new S3Client({
    region: process.env.S3_REGION?.trim() || 'us-east-1',
    ...(endpoint ? { endpoint, forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false' } : {}),
    ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
  })
  return cachedClient
}

/** Check bucket access without listing or reading object contents. */
export async function checkBucketAccess(timeoutMs = 2500) {
  const bucket = requiredEnv('S3_BUCKET')
  await getStorageClient().send(
    new HeadBucketCommand({ Bucket: bucket }),
    { abortSignal: AbortSignal.timeout(timeoutMs) },
  )
}

function safeFileName(fileName: string) {
  const leaf = basename(fileName).normalize('NFKC').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)
  const extension = extname(leaf).toLowerCase()
  if (!leaf || leaf === '.' || leaf === '..') throw new Error('A valid file name is required.')
  if (!['.png', '.jpg', '.jpeg', '.webp', '.glb'].includes(extension)) {
    throw new Error('Only PNG, JPEG, WebP, and GLB files can be stored.')
  }
  return leaf
}

function validateExpiry(expiresIn: number) {
  if (!Number.isInteger(expiresIn) || expiresIn < 60 || expiresIn > 3600) {
    throw new Error('Presigned URL expiry must be between 60 and 3600 seconds.')
  }
}

/** Create a short-lived PUT URL. The caller must send the same Content-Type header. */
export async function createPresignedUpload(input: {
  fileName: string
  contentType: string
  expiresIn?: number
}): Promise<PresignedUpload> {
  const contentType = input.contentType.toLowerCase().trim()
  if (!UPLOAD_CONTENT_TYPES.has(contentType)) throw new Error('Unsupported upload content type.')
  const expiresIn = input.expiresIn ?? 900
  validateExpiry(expiresIn)

  const bucket = requiredEnv('S3_BUCKET')
  const objectKey = `jobs/${randomUUID()}/input/${safeFileName(input.fileName)}`
  const command = new PutObjectCommand({ Bucket: bucket, Key: objectKey, ContentType: contentType })
  const uploadUrl = await getSignedUrl(getStorageClient(), command, { expiresIn })

  return { objectKey, uploadUrl, method: 'PUT', headers: { 'content-type': contentType }, expiresIn }
}

/** Create a short-lived GET URL for a private input or generated model object. */
export async function createPresignedDownload(objectKey: string, expiresIn = 900) {
  validateExpiry(expiresIn)
  if (!objectKey || objectKey.startsWith('/') || objectKey.includes('\\') || objectKey.split('/').includes('..')) {
    throw new Error('A valid object key is required.')
  }
  const command = new GetObjectCommand({ Bucket: requiredEnv('S3_BUCKET'), Key: objectKey })
  return getSignedUrl(getStorageClient(), command, { expiresIn })
}

/** Store an image or generated model as a private object. */
export async function putPrivateObject(input: {
  objectKey: string
  contentType: string
  body: Uint8Array
}) {
  const bucket = requiredEnv('S3_BUCKET')
  if (!input.objectKey || input.objectKey.startsWith('/') || input.objectKey.includes('..') || input.objectKey.includes('\\')) {
    throw new Error('A valid storage key is required.')
  }
  await getStorageClient().send(new PutObjectCommand({
    Bucket: bucket,
    Key: input.objectKey,
    ContentType: input.contentType,
    Body: input.body,
  }))
}

export async function deletePrivateObject(objectKey: string) {
  await getStorageClient().send(new DeleteObjectCommand({ Bucket: requiredEnv('S3_BUCKET'), Key: objectKey }))
}
