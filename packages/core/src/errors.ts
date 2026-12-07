export class AppError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Permission refusée.') {
    super(message, 'FORBIDDEN', 403);
  }
}

export class HierarchyError extends AppError {
  constructor(message = 'Action impossible : la hiérarchie des rôles ne le permet pas.') {
    super(message, 'HIERARCHY', 403);
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 'VALIDATION', 400);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Élément introuvable.') {
    super(message, 'NOT_FOUND', 404);
  }
}

export class DiscordFailureError extends AppError {
  constructor(
    message = 'Discord a refusé ou n’a pas pu exécuter l’action.',
    readonly cause?: unknown,
  ) {
    super(message, 'DISCORD_FAILURE', 502);
  }
}
