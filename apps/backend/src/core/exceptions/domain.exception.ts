import { HttpException, HttpStatus } from '@nestjs/common';
import { ApiErrorDetail, ErrorCode } from '@cincod/shared-types';

export class DomainException extends HttpException {
  public readonly code: ErrorCode | string;
  public readonly details?: ApiErrorDetail[];

  constructor(
    code: ErrorCode | string,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    details?: ApiErrorDetail[],
  ) {
    super({ code, message, details }, status);
    this.code = code;
    this.details = details;
  }
}
