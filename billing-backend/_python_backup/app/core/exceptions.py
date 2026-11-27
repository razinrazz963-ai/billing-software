from fastapi import HTTPException, status


class AppError(HTTPException):
    """Domain error with a stable machine-readable code for the frontend."""

    def __init__(self, status_code: int, code: str, message: str):
        super().__init__(status_code=status_code, detail={"code": code, "message": message})


def not_found(entity: str) -> AppError:
    return AppError(status.HTTP_404_NOT_FOUND, "not_found", f"{entity} not found")


def bad_request(code: str, message: str) -> AppError:
    return AppError(status.HTTP_400_BAD_REQUEST, code, message)


def conflict(code: str, message: str) -> AppError:
    return AppError(status.HTTP_409_CONFLICT, code, message)


def forbidden(message: str = "Not allowed", code: str = "forbidden") -> AppError:
    return AppError(status.HTTP_403_FORBIDDEN, code, message)


def unauthorized(message: str = "Not authenticated") -> AppError:
    err = AppError(status.HTTP_401_UNAUTHORIZED, "unauthorized", message)
    err.headers = {"WWW-Authenticate": "Bearer"}
    return err
