<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <title>Rows</title>
</head>
<body>
    <ul>
        @foreach ($items as $item)
            <li>{{ $item->name }}: {{ $item->price }}</li>
        @endforeach
    </ul>
</body>
</html>
