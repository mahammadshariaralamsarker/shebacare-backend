import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class ValidateOfferDto {
  @IsString() @MinLength(1) @MaxLength(30) code: string;
}

export class NewsletterDto {
  @IsEmail() @MaxLength(200) email: string;
}

export class ContactDto {
  @IsString() @MinLength(2) @MaxLength(100) name: string;
  @IsEmail() @MaxLength(200) email: string;
  @IsOptional() @Matches(/^[+0-9][0-9\s-]{6,19}$/, { message: 'phone must be a valid contact number' }) phone?: string;
  @IsString() @MinLength(3) @MaxLength(2000) message: string;
}
