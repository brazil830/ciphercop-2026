export type ValidationErrors<T extends object> = Partial<Record<keyof T, string>>;

export interface PasswordStrength {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  score: number;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validatePasswordStrength(password: string): PasswordStrength {
  const minLength = password.length >= 12;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  const score = [minLength, hasUpper, hasLower, hasNumber, hasSymbol].filter(Boolean).length;
  return { minLength, hasUpper, hasLower, hasNumber, hasSymbol, score };
}

export function validateLogin(input: { username: string; password: string }): ValidationErrors<typeof input> {
  const errors: ValidationErrors<typeof input> = {};
  if (!input.username.trim()) errors.username = "Username is required.";
  if (!input.password) errors.password = "Password is required.";
  return errors;
}

export interface RegistrationInput {
  fullName: string;
  email: string;
  organization: string;
  badgeId: string;
  requestedRole: string;
  password: string;
  confirmPassword: string;
}

export function validateRegistration(input: RegistrationInput): ValidationErrors<RegistrationInput> {
  const errors: ValidationErrors<RegistrationInput> = {};
  if (input.fullName.trim().length < 2) errors.fullName = "Full name is required.";
  if (!EMAIL_RE.test(input.email.trim())) errors.email = "Enter a valid agency email address.";
  if (input.organization.trim().length < 2) errors.organization = "Agency or department name is required.";
  if (input.badgeId.trim().length < 2) errors.badgeId = "Badge or service identifier is required.";
  if (!input.requestedRole) errors.requestedRole = "Select a requested operational role.";
  const strength = validatePasswordStrength(input.password);
  if (strength.score < 4 || !strength.minLength) {
    errors.password = "Password must be at least 12 characters and meet complexity rules.";
  }
  if (input.confirmPassword !== input.password) {
    errors.confirmPassword = "Passwords do not match.";
  }
  return errors;
}

export function validateForgotPassword(input: { identifier: string }): ValidationErrors<typeof input> {
  const errors: ValidationErrors<typeof input> = {};
  if (input.identifier.trim().length < 3) errors.identifier = "Enter your username or agency email.";
  return errors;
}

export interface ResetPasswordInput {
  token: string;
  password: string;
  confirmPassword: string;
}

export function validateResetPassword(input: ResetPasswordInput): ValidationErrors<ResetPasswordInput> {
  const errors: ValidationErrors<ResetPasswordInput> = {};
  if (input.token.trim().length < 6) errors.token = "Enter the 6+ character recovery token.";
  const strength = validatePasswordStrength(input.password);
  if (strength.score < 4 || !strength.minLength) {
    errors.password = "Password must be at least 12 characters and meet complexity rules.";
  }
  if (input.confirmPassword !== input.password) {
    errors.confirmPassword = "Passwords do not match.";
  }
  return errors;
}

export function validateOtp(input: { code: string }): ValidationErrors<typeof input> {
  const errors: ValidationErrors<typeof input> = {};
  if (!/^\d{6}$/.test(input.code.trim())) {
    errors.code = "Enter the 6-digit verification code.";
  }
  return errors;
}

export interface DemoRequestInput {
  fullName: string;
  agency: string;
  email: string;
  role: string;
  useCase: string;
  message: string;
}

export function validateDemoRequest(input: DemoRequestInput): ValidationErrors<DemoRequestInput> {
  const errors: ValidationErrors<DemoRequestInput> = {};
  if (input.fullName.trim().length < 2) errors.fullName = "Full name is required.";
  if (input.agency.trim().length < 2) errors.agency = "Department or agency name is required.";
  if (!EMAIL_RE.test(input.email.trim())) errors.email = "Enter a valid official email address.";
  if (!input.role) errors.role = "Select your role.";
  if (!input.useCase) errors.useCase = "Select a primary operational use case.";
  if (input.message.trim().length < 10) errors.message = "Provide at least 10 characters describing your operational needs.";
  return errors;
}

export interface OnboardingProfileInput {
  displayName: string;
  callsign: string;
  unit: string;
}

export function validateOnboardingProfile(input: OnboardingProfileInput): ValidationErrors<OnboardingProfileInput> {
  const errors: ValidationErrors<OnboardingProfileInput> = {};
  if (input.displayName.trim().length < 2) errors.displayName = "Display name must be at least 2 characters.";
  if (input.callsign.trim().length < 2) errors.callsign = "Operator callsign is required.";
  if (input.unit.trim().length < 2) errors.unit = "Assigned division or unit is required.";
  return errors;
}

export interface OnboardingOrgInput {
  agencyName: string;
  jurisdiction: string;
  agencyType: string;
}

export function validateOnboardingOrg(input: OnboardingOrgInput): ValidationErrors<OnboardingOrgInput> {
  const errors: ValidationErrors<OnboardingOrgInput> = {};
  if (input.agencyName.trim().length < 2) errors.agencyName = "Agency name is required.";
  if (input.jurisdiction.trim().length < 2) errors.jurisdiction = "Operational jurisdiction is required.";
  if (!input.agencyType) errors.agencyType = "Select an organization type.";
  return errors;
}

export function hasValidationErrors<T extends object>(errors: ValidationErrors<T>): boolean {
  return Object.values(errors).some((v) => typeof v === "string" && v.length > 0);
}
