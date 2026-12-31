import type { HelpTourDefinition } from '../types';

/**
 * Recorridos interactivos para las pantallas de autenticación (`(auth)`):
 * /login, /setup-password y /superadmin-login.
 */

export const TENANT_LOGIN_TOUR: HelpTourDefinition = {
  id: 'auth:login',
  title: 'Guía: Inicio de Sesión 5D',
  subtitle: 'Conoce los dos métodos de ingreso y cómo restablecer tu clave.',
  category: 'Acceso',
  steps: [
    {
      id: 'login-card',
      selector: '[data-tour="auth-card"]',
      title: 'Acceso Único Institucional',
      description:
        'Ingresa con tu correo registrado. El sistema te redirigirá automáticamente al portal que corresponde a tu rol (Administración, Docente, Estudiante o Acudiente).',
      badge: 'Acceso',
      placement: 'left',
    },
    {
      id: 'login-tabs',
      selector: '[data-tour="form-tabs"]',
      title: 'Dos Métodos de Autenticación',
      description:
        'Puedes entrar con tu Contraseña habitual o elegir "Correo + OTP" para recibir un código temporal de 6 dígitos en tu correo electrónico sin necesidad de recordar contraseña.',
      tip: 'Si es tu primera vez en la plataforma, puedes usar Correo + OTP o definir tu contraseña en el enlace inferior.',
      badge: 'Métodos',
      placement: 'bottom',
    },
    {
      id: 'login-links',
      selector: '[data-tour="auth-footer-links"]',
      title: 'Recuperación y Registro',
      description:
        'Usa estos enlaces para definir o restablecer tu contraseña con OTP, crear una cuenta si el registro público está abierto o regresar al portal principal del colegio.',
      badge: 'Opciones',
      placement: 'top',
    },
  ],
};

export const SETUP_PASSWORD_TOUR: HelpTourDefinition = {
  id: 'auth:setup-password',
  title: 'Guía: Definir o Restablecer Contraseña',
  subtitle: 'Cómo configurar una clave segura mediante código OTP.',
  category: 'Seguridad',
  steps: [
    {
      id: 'setup-card',
      selector: '[data-tour="auth-card"]',
      title: 'Verificación en 2 Pasos por Correo',
      description:
        'Primero ingresa tu correo registrado para recibir un código OTP de 6 dígitos. Luego digita ese código y define tu nueva contraseña.',
      tip: 'La contraseña debe tener mínimo 8 caracteres, incluyendo mayúscula, minúscula y número.',
      badge: 'Contraseña Segura',
      placement: 'left',
    },
    {
      id: 'setup-return',
      selector: '[data-tour="setup-back-link"]',
      title: 'Volver a Iniciar Sesión',
      description:
        'Una vez guardada la nueva contraseña podrás volver de inmediato a la pantalla de inicio de sesión.',
      badge: 'Acceso',
      placement: 'top',
    },
  ],
};

export const SUPERADMIN_LOGIN_TOUR: HelpTourDefinition = {
  id: 'auth:superadmin-login',
  title: 'Guía: Acceso SuperAdmin SaaS',
  subtitle: 'Ingreso aislado al plano de control de plataforma (db_cincod).',
  category: 'SuperAdmin',
  steps: [
    {
      id: 'sa-login-card',
      selector: '[data-tour="auth-card"]',
      title: 'Autenticación de Nivel Plataforma',
      description:
        'Esta consola opera de forma independiente sobre la base maestra db_cincod para administrar colegios, planes, módulos globales y migraciones.',
      badge: 'Nivel Plataforma',
      placement: 'left',
    },
    {
      id: 'sa-login-tabs',
      selector: '[data-tour="form-tabs"]',
      title: 'Ingreso por Contraseña o Código OTP',
      description:
        'Selecciona entre iniciar sesión con contraseña Argon2id o solicitar un código OTP de 6 dígitos al correo autorizado de SuperAdmin.',
      badge: 'Métodos',
      placement: 'bottom',
    },
  ],
};
