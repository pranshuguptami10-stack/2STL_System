import express from 'express'
import cors from 'cors'
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import crypto from 'crypto'
import { v4 as uuidv4 } from 'uuid'
import Joi from 'joi'

const app = express()
app.use(express.json())
app.use(cors({ origin: '*' }))

const s3 = new S3Client({ region: 'us-east-1' })
const BUCKET = process.env.BUCKET_NAME || '2stl-models'

// Validation schema
const uploadSchema = Joi.object({
  filename: Joi.string().required(),
  mimeType: Joi.string().required(),
  fileSize: Joi.number().integer().min(1).max(500 * 1024 * 1024), // max 500MB
})

// Generate safe filename for S3
function sanitizeS3Key(filename) {
  const ext = filename.split('.').pop() || 'stl'
  const timestamp = Date.now()
  const safeName = filename.replace(/[^a-z0-9.]/gi, '-').toLowerCase()
  return `${timestamp}-${safeName}.${ext}`
}

// POST: Request presigned upload URL
app.post('/jobs/request-upload', async (req, res) => {
  try {
    const { error, value } = uploadSchema.validate(req.body)
    if (error) {
      return res.status(400).json({ error: error.details.map(d => d.message).join(', ') })
    }

    const { filename, mimeType, fileSize } = value
    const safeKey = sanitizeS3Key(filename)

    // Generate presigned PUT URL for uploading to S3 uploads/ prefix
    const putCommand = new PutObjectCommand({
      Bucket: BUCKET,
      Key: `uploads/${safeKey}`,
      ContentType: mimeType,
    })

    const putUrl = await getSignedUrl(s3, putCommand, {
      expiresIn: 600, // 10 minutes - optimal for large file uploads
    })

    // Generate presigned GET URL for downloading result (shorter expiry)
    const getCommand = new GetObjectCommand({
      Bucket: BUCKET,
      Key: `models/${safeKey}`,
    })

    const getUrl = await getSignedUrl(s3, getCommand, {
      expiresIn: 300, // 5 minutes for download
    })

    res.json({
      uploadUrl: putUrl,
      jobId: uuidv4(),
      filename: safeKey,
      downloadUrl: getUrl,
      expiresInSeconds: 600,
    })
  } catch (err) {
    console.error('Upload URL error:', err)
    res.status(500).json({ error: 'Failed to generate upload URL' })
  }
})

// GET: Check job status
app.get('/jobs/:jobId/status', async (req, res) => {
  try {
    const { jobId } = req.params

    // In production, check SQS or DynamoDB for job completion
    // For now, return immediate status
    res.json({
      jobId,
      status: 'processing',
      progress: 0,
    })
  } catch (err) {
    console.error('Status check error:', err)
    res.status(500).json({ error: 'Failed to check job status' })
  }
})

const PORT = process.env.PORT || 3000
app.listen(PORT, () => {
  console.log(`API Gateway running on port ${PORT}`)
})

export default app
