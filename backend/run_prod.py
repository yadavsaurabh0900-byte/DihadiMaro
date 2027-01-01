import os
import uvicorn


def main() -> None:
    workers = max(2, min(8, (os.cpu_count() or 2)))
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", "8000")),
        workers=workers,
        proxy_headers=True,
        forwarded_allow_ips="*",
        timeout_keep_alive=30,
        limit_concurrency=500,
    )


if __name__ == "__main__":
    main()
