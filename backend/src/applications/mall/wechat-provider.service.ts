import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  createDecipheriv,
  createSign,
  createVerify,
  randomBytes,
  X509Certificate,
} from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { SystemSettingsService } from '@/domains/system-settings/system-settings.service';

export interface WechatSession {
  openId: string;
  unionId?: string;
}

export interface WechatPayParameters {
  appId: string;
  timeStamp: string;
  nonceStr: string;
  package: string;
  signType: 'RSA';
  paySign: string;
}

export interface WechatNotifyHeaders {
  serial?: string;
  nonce?: string;
  signature?: string;
  timestamp?: string;
}

export interface WechatTransactionResource {
  out_trade_no: string;
  transaction_id?: string;
  trade_state?: string;
  success_time?: string;
  amount?: { total?: number; currency?: string };
  payer?: { openid?: string };
}

export interface WechatRefundResource {
  out_refund_no: string;
  refund_id?: string;
  refund_status?: 'SUCCESS' | 'CLOSED' | 'PROCESSING' | 'ABNORMAL';
  success_time?: string;
  amount?: {
    refund?: number;
    total?: number;
    payer_refund?: number;
    payer_total?: number;
    currency?: string;
  };
}

@Injectable()
export class WechatProviderService {
  constructor(private readonly settings: SystemSettingsService) {}

  async exchangeCode(code: string): Promise<WechatSession> {
    const normalized = code?.trim();
    if (!normalized) throw new BadRequestException('微信登录 code 不能为空');
    const { wechatAppId, wechatAppSecret } = await this.settings.getMiniProgramAuthSetting();
    if (!wechatAppId || !wechatAppSecret) {
      throw new InternalServerErrorException('当前租户未配置微信登录参数');
    }
    const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
    url.searchParams.set('appid', wechatAppId);
    url.searchParams.set('secret', wechatAppSecret);
    url.searchParams.set('js_code', normalized);
    url.searchParams.set('grant_type', 'authorization_code');
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new BadGatewayException('微信登录服务暂不可用');
    }
    const body = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok || typeof body.openid !== 'string' || !body.openid) {
      throw new UnauthorizedException('微信授权失败');
    }
    return {
      openId: body.openid,
      unionId: typeof body.unionid === 'string' ? body.unionid : undefined,
    };
  }

  async createMiniProgramOrder(input: {
    description: string;
    outTradeNo: string;
    amount: Prisma.Decimal | number | string;
    payerOpenId: string;
    callbackToken: string;
    callbackKind?: 'payments' | 'recharges';
  }): Promise<{ prepayId: string; payParameters: WechatPayParameters }> {
    const config = await this.getPayConfig();
    const notifyUrl = new URL(config.notifyUrl);
    const callbackKind = input.callbackKind || 'payments';
    notifyUrl.pathname = `${notifyUrl.pathname.replace(/\/$/, '')}/wechat/${callbackKind}/${input.callbackToken}`;
    const response = await this.requestWechat<{ prepay_id?: string }>({
      method: 'POST',
      path: '/v3/pay/transactions/jsapi',
      body: {
        appid: config.appId,
        mchid: config.mchId,
        description: input.description.slice(0, 120),
        out_trade_no: input.outTradeNo,
        notify_url: notifyUrl.toString(),
        amount: { total: this.toFen(input.amount), currency: 'CNY' },
        payer: { openid: input.payerOpenId },
      },
    });
    if (!response.prepay_id) throw new BadGatewayException('微信支付下单失败');
    return {
      prepayId: response.prepay_id,
      payParameters: this.buildPayParameters(config.appId, response.prepay_id, config.privateKey),
    };
  }

  async createMiniProgramPayParameters(prepayId: string): Promise<WechatPayParameters> {
    const normalized = prepayId?.trim();
    if (!normalized) throw new BadRequestException('微信支付 prepay_id 不能为空');
    const config = await this.getPayConfig();
    return this.buildPayParameters(config.appId, normalized, config.privateKey);
  }

  async closeOrder(outTradeNo: string): Promise<void> {
    const normalized = outTradeNo?.trim();
    if (!normalized) throw new BadRequestException('微信支付订单号不能为空');
    const config = await this.getPayConfig();
    await this.requestWechat<Record<string, never>>({
      method: 'POST',
      path: `/v3/pay/transactions/out-trade-no/${encodeURIComponent(normalized)}/close`,
      body: { mchid: config.mchId },
    });
  }

  async createRefund(input: {
    outTradeNo: string;
    outRefundNo: string;
    totalAmount: Prisma.Decimal | number | string;
    refundAmount: Prisma.Decimal | number | string;
    callbackToken: string;
    reason?: string;
  }): Promise<{ refundId: string; status: WechatRefundResource['refund_status'] }> {
    const config = await this.getPayConfig();
    const notifyUrl = new URL(config.refundNotifyUrl || config.notifyUrl);
    notifyUrl.pathname = `${notifyUrl.pathname.replace(/\/$/, '')}/wechat/refunds/${input.callbackToken}`;
    const response = await this.requestWechat<{
      refund_id?: string;
      out_refund_no?: string;
      status?: WechatRefundResource['refund_status'];
    }>({
      method: 'POST',
      path: '/v3/refund/domestic/refunds',
      body: {
        out_trade_no: input.outTradeNo,
        out_refund_no: input.outRefundNo,
        ...(input.reason?.trim() ? { reason: input.reason.trim().slice(0, 80) } : {}),
        notify_url: notifyUrl.toString(),
        amount: {
          refund: this.toFen(input.refundAmount),
          total: this.toFen(input.totalAmount),
          currency: 'CNY',
        },
      },
    });
    if (!response.refund_id || response.out_refund_no !== input.outRefundNo || !response.status) {
      throw new BadGatewayException('微信退款返回无效');
    }
    return { refundId: response.refund_id, status: response.status };
  }

  async verifyAndDecryptNotify<T extends object = WechatTransactionResource>(
    rawBody: string,
    headers: WechatNotifyHeaders,
  ): Promise<T> {
    const config = await this.getPayConfig();
    if (!headers.timestamp || !headers.nonce || !headers.signature) {
      throw new BadRequestException('微信支付回调头缺失');
    }
    const timestamp = Number(headers.timestamp);
    if (!Number.isInteger(timestamp) || Math.abs(Date.now() - timestamp * 1000) > 5 * 60_000) {
      throw new BadRequestException('微信支付回调时间戳无效');
    }
    const publicKey = await this.resolvePlatformPublicKey(
      config.platformPublicKey,
      config.platformCertPath,
      headers.serial,
    );
    const valid = createVerify('RSA-SHA256')
      .update(`${headers.timestamp}\n${headers.nonce}\n${rawBody}\n`)
      .verify(publicKey, headers.signature, 'base64');
    if (!valid) throw new BadRequestException('微信支付回调验签失败');

    let envelope: { resource?: { associated_data?: string; nonce?: string; ciphertext?: string } };
    try {
      envelope = JSON.parse(rawBody) as typeof envelope;
    } catch {
      throw new BadRequestException('微信支付回调报文无效');
    }
    const resource = envelope.resource;
    if (!resource?.nonce || !resource.ciphertext) {
      throw new BadRequestException('微信支付回调资源缺失');
    }
    try {
      const encrypted = Buffer.from(resource.ciphertext, 'base64');
      const decipher = createDecipheriv(
        'aes-256-gcm',
        Buffer.from(config.apiV3Key, 'utf8'),
        Buffer.from(resource.nonce, 'utf8'),
      );
      decipher.setAuthTag(encrypted.subarray(encrypted.length - 16));
      if (resource.associated_data) decipher.setAAD(Buffer.from(resource.associated_data));
      const plaintext = Buffer.concat([
        decipher.update(encrypted.subarray(0, encrypted.length - 16)),
        decipher.final(),
      ]).toString('utf8');
      return JSON.parse(plaintext) as T;
    } catch {
      throw new BadRequestException('微信支付回调解密失败');
    }
  }

  private async requestWechat<T>(input: {
    method: 'GET' | 'POST';
    path: string;
    body?: Record<string, unknown>;
  }): Promise<T> {
    const config = await this.getPayConfig();
    const bodyText = input.body ? JSON.stringify(input.body) : '';
    const nonce = randomBytes(16).toString('hex');
    const timestamp = String(Math.floor(Date.now() / 1000));
    const message = `${input.method}\n${input.path}\n${timestamp}\n${nonce}\n${bodyText}\n`;
    const signature = createSign('RSA-SHA256').update(message).sign(config.privateKey, 'base64');
    const authorization = `WECHATPAY2-SHA256-RSA2048 mchid="${config.mchId}",nonce_str="${nonce}",signature="${signature}",timestamp="${timestamp}",serial_no="${config.mchSerialNo}"`;
    let response: Response;
    try {
      response = await fetch(`https://api.mch.weixin.qq.com${input.path}`, {
        method: input.method,
        headers: {
          accept: 'application/json',
          authorization,
          'content-type': 'application/json',
          'user-agent': 'peach-mall/1.0',
        },
        body: input.method === 'POST' ? bodyText : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new BadGatewayException('微信支付服务暂不可用');
    }
    const text = await response.text();
    let result: T;
    try {
      result = text ? JSON.parse(text) as T : {} as T;
    } catch {
      throw new BadGatewayException('微信支付服务返回无效');
    }
    if (!response.ok) throw new BadGatewayException('微信支付服务调用失败');
    return result;
  }

  private async getPayConfig() {
    const [pay, mini] = await Promise.all([
      this.settings.getWechatPaySetting(),
      this.settings.getMiniProgramAuthSetting(),
    ]);
    if (!mini.wechatAppId || !pay.mchId || !pay.mchSerialNo || !pay.apiV3Key
      || !pay.notifyUrl || !pay.privateKey || (!pay.platformPublicKey && !pay.platformCertPath)) {
      throw new InternalServerErrorException('当前租户微信支付配置不完整');
    }
    if (pay.apiV3Key.length !== 32) {
      throw new InternalServerErrorException('微信支付 APIv3 Key 长度必须为 32 位');
    }
    let notifyUrl: URL;
    try {
      notifyUrl = new URL(pay.notifyUrl);
    } catch {
      throw new InternalServerErrorException('微信支付回调地址无效');
    }
    if (notifyUrl.protocol !== 'https:') {
      throw new InternalServerErrorException('微信支付回调必须使用 HTTPS');
    }
    return {
      ...pay,
      notifyUrl: notifyUrl.toString(),
      appId: mini.wechatAppId,
      privateKey: pay.privateKey.replace(/\\n/g, '\n'),
    };
  }

  private buildPayParameters(appId: string, prepayId: string, privateKey: string): WechatPayParameters {
    const timeStamp = String(Math.floor(Date.now() / 1000));
    const nonceStr = randomBytes(16).toString('hex');
    const packageValue = `prepay_id=${prepayId}`;
    const paySign = createSign('RSA-SHA256')
      .update(`${appId}\n${timeStamp}\n${nonceStr}\n${packageValue}\n`)
      .sign(privateKey, 'base64');
    return { appId, timeStamp, nonceStr, package: packageValue, signType: 'RSA', paySign };
  }

  private toFen(amount: Prisma.Decimal | number | string): number {
    const fen = new Prisma.Decimal(amount).mul(100);
    if (!fen.isInteger() || fen.lte(0) || fen.gt(99_999_999_999)) {
      throw new BadRequestException('支付金额必须是有效的人民币分值');
    }
    return fen.toNumber();
  }

  private async resolvePlatformPublicKey(
    configuredKey: string,
    certificatePath: string,
    callbackSerial?: string,
  ) {
    if (configuredKey.trim()) return configuredKey.replace(/\\n/g, '\n');
    const path = isAbsolute(certificatePath) ? certificatePath : resolve(process.cwd(), certificatePath);
    const certificate = new X509Certificate(await readFile(path, 'utf8'));
    if (callbackSerial && certificate.serialNumber.replace(/^0+/, '').toUpperCase()
      !== callbackSerial.replace(/^0+/, '').toUpperCase()) {
      throw new BadRequestException('微信支付回调证书序列号不匹配');
    }
    return certificate.publicKey;
  }
}
