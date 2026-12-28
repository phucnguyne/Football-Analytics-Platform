const { generateKeyPairSync } = require('node:crypto')

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('nodemailer', () => ({ createTransport: jest.fn() }))
jest.mock('@app/database/src/client', () => ({
  $queryRaw: jest.fn(),
  authToken: { deleteMany: jest.fn() },
  authEmailJob: { findFirst: jest.fn(), deleteMany: jest.fn(), updateMany: jest.fn() },
}))

const nodemailer = require('nodemailer')
const prisma = require('@app/database/src/client')
const { sealMail } = require('@/lib/account/mail-payload')
const { sendAccountEmails } = require('@/lib/account/mail-worker')

const originalEnv = process.env
const availableAt = new Date('2026-12-01T14:30:00.000Z')
const tokenHash = 'a'.repeat(64)
const mail = {
  to: 'recipient@example.com',
  subject: 'Verify your email',
  text: 'Verification code: 012345',
}
const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
})

beforeEach(() => {
  process.env = {
    ...originalEnv,
    AUTH_MAIL_PUBLIC_KEY: keys.publicKey,
    AUTH_MAIL_PRIVATE_KEY: keys.privateKey,
    AUTH_MAIL_GMAIL_USER: 'sender@gmail.com',
    AUTH_MAIL_GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop',
  }
  prisma.$queryRaw.mockResolvedValue([{ tokenHash, attempts: 1, availableAt }])
  prisma.authEmailJob.findFirst.mockReturnValue({ payload: sealMail(mail), token: { createdAt: new Date() } })
  jest.spyOn(console, 'info').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  process.env = originalEnv
  jest.restoreAllMocks()
})

test('Gmail delivers the encrypted account code over SMTP and retries a temporary rejection', async () => {
  const temporaryFailure = Object.assign(new Error('SMTP temporarily unavailable'), { responseCode: 421 })
  const sendMail = jest.fn()
    .mockRejectedValueOnce(temporaryFailure)
    .mockResolvedValueOnce({ accepted: [mail.to] })
  nodemailer.createTransport.mockReturnValue({ sendMail })

  await expect(sendAccountEmails()).resolves.toEqual({ sent: 0, failed: 1 })
  const [warning] = console.warn.mock.calls[0]
  expect(JSON.parse(warning)).toMatchObject({
    event: 'auth_email_delivery_failed', status: 421, attempt: 1, terminal: false, requestId: expect.any(String),
  })
  expect(warning).not.toContain(mail.to)
  expect(warning).not.toContain(mail.text)
  expect(prisma.authEmailJob.updateMany).toHaveBeenCalledWith({
    where: { tokenHash, availableAt }, data: { availableAt: expect.any(Date) },
  })
  expect(prisma.authEmailJob.deleteMany).not.toHaveBeenCalled()

  await expect(sendAccountEmails()).resolves.toEqual({ sent: 1, failed: 0 })
  expect(nodemailer.createTransport).toHaveBeenCalledWith(expect.objectContaining({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: 'sender@gmail.com', pass: 'abcdefghijklmnop' },
  }))
  const message = {
    ...mail,
    from: { name: 'Football Analytics', address: 'sender@gmail.com' },
    messageId: `<football-auth.${tokenHash}@gmail.com>`,
  }
  expect(sendMail.mock.calls).toEqual([[message], [message]])
  expect(prisma.authEmailJob.deleteMany).toHaveBeenCalledWith({ where: { tokenHash, availableAt } })
})

test('an incomplete Gmail configuration leaves pending messages untouched', async () => {
  delete process.env.AUTH_MAIL_GMAIL_APP_PASSWORD
  await expect(sendAccountEmails()).rejects.toThrow('Gmail SMTP credentials are incomplete')
  expect(nodemailer.createTransport).not.toHaveBeenCalled()
  expect(prisma.$queryRaw).not.toHaveBeenCalled()
})
