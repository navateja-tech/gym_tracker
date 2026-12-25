from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(default="", max_length=120)
    timezone: str = Field(default="UTC", max_length=64)
    remember_me: bool = True


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = True


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=10, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)


class UserPreferencesOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    unit_system: str = "kg"
    default_rest_seconds: int = 90
    default_target_sets: int = 3
    default_min_reps: int = 8
    default_max_reps: int = 12
    default_weight_increment_kg: float = 2.5
    auto_start_timer: bool = True
    auto_expand_timer: bool = False
    timer_sound: bool = True
    timer_vibration: bool = True
    show_previous_values: bool = True
    auto_prefill_previous: bool = True
    theme: str = "dark"
    predefined_routine_loaded: bool = False
    onboarding_completed: bool = False
    version: int = 1
    updated_at: Optional[datetime] = None


class UserPreferencesUpdate(BaseModel):
    unit_system: Optional[str] = Field(default=None, pattern="^(kg|lb)$")
    default_rest_seconds: Optional[int] = Field(default=None, ge=10, le=600)
    default_target_sets: Optional[int] = Field(default=None, ge=1, le=20)
    default_min_reps: Optional[int] = Field(default=None, ge=1, le=100)
    default_max_reps: Optional[int] = Field(default=None, ge=1, le=200)
    default_weight_increment_kg: Optional[float] = Field(default=None, gt=0, le=50)
    auto_start_timer: Optional[bool] = None
    auto_expand_timer: Optional[bool] = None
    timer_sound: Optional[bool] = None
    timer_vibration: Optional[bool] = None
    show_previous_values: Optional[bool] = None
    auto_prefill_previous: Optional[bool] = None
    theme: Optional[str] = Field(default=None, pattern="^(dark|light|system)$")
    onboarding_completed: Optional[bool] = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    full_name: str
    timezone: str
    created_at: datetime
    preferences: Optional[UserPreferencesOut] = None


class AuthStatusResponse(BaseModel):
    user: UserOut
    registration_enabled: bool = True
    email_reset_enabled: bool = False
