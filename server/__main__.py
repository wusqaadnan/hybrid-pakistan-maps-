"""python -m server   (from the pakistan-maps folder)"""
import uvicorn

from .config import HOST, PORT, TOMTOM_KEY

if __name__ == "__main__":
    print(f"Hybrid Pakistan Maps on http://{HOST}:{PORT}  (TomTom traffic: {'on' if TOMTOM_KEY else 'off, set TOMTOM_KEY'})")
    uvicorn.run("server.main:app", host=HOST, port=PORT)
