"""The benchmark's FastAPI app: the five routes, SQLAlchemy 2 on asyncpg, Jinja2 views, Starlette's session.

The session-free routes live on the main app; /page and /rows on a sub-app mounted at / with the session middleware.
"""

import os
import random

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, PlainTextResponse
from fastapi.templating import Jinja2Templates
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from starlette.middleware.sessions import SessionMiddleware

engine = create_async_engine(os.environ["DATABASE_URL"])
Session = async_sessionmaker(engine, expire_on_commit=False)
templates = Jinja2Templates(directory=os.path.join(os.path.dirname(__file__), "templates"))


class Base(DeclarativeBase):
    pass


class Item(Base):
    """The benchmark's table, seeded by bench/seed.mjs."""

    __tablename__ = "items"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str]
    price: Mapped[int]


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/plaintext")
async def plaintext():
    return PlainTextResponse("Hello, World!")


@app.get("/json")
async def json_message():
    return {"message": "Hello, World!"}


@app.get("/db")
async def db(id: int | None = None):
    """?id= when given (the checks), else a random row."""
    async with Session() as session:
        item = await session.get(Item, id or random.randint(1, 10_000))
    return {"id": item.id, "name": item.name, "price": item.price}


web = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
web.add_middleware(SessionMiddleware, secret_key=os.environ["SESSION_SECRET"])


@web.get("/page", response_class=HTMLResponse)
async def page(request: Request):
    visits = int(request.session.get("visits", 0)) + 1
    request.session["visits"] = visits
    return templates.TemplateResponse(request, "page.html", {"visits": visits})


@web.get("/rows", response_class=HTMLResponse)
async def rows(request: Request):
    async with Session() as session:
        items = (await session.scalars(select(Item).order_by(Item.id).limit(20))).all()
    return templates.TemplateResponse(request, "rows.html", {"items": items})


app.mount("/", web)
