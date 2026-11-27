from pydantic import BaseModel, Field

from app.schemas.common import ORM


class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class RefreshIn(BaseModel):
    refresh_token: str


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class MeOut(ORM):
    id: int
    email: str
    full_name: str
    role: str
    business_id: int | None
    branch_id: int | None
    enabled_modules: list[str] = []
    business_type: str | None = None
