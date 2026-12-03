<?php

use App\Models\Item;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::get('/plaintext', fn () => response('Hello, World!', 200, ['Content-Type' => 'text/plain']));
Route::get('/json', fn () => response()->json(['message' => 'Hello, World!']));
// ?id= when given (the checks), else a random row.
Route::get('/db', fn (Request $request) => response()->json(Item::find((int) $request->query('id') ?: random_int(1, 10000))));
