<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** The benchmark's table, seeded by bench/seed.mjs (no migration of its own). */
class Item extends Model
{
    protected $table = 'items';

    public $timestamps = false;

    protected $casts = ['id' => 'integer', 'price' => 'integer'];
}
