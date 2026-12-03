<?php

use App\Models\Item;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::get('/', fn () => view('welcome'));

Route::get('/page', function (Request $request) {
    $visits = (int) $request->session()->get('visits', 0) + 1;
    $request->session()->put('visits', $visits);

    return view('page', ['visits' => $visits]);
});

Route::get('/rows', fn () => view('rows', ['items' => Item::orderBy('id')->limit(20)->get()]));
